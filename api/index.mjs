import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';
import { INITIAL_BUILDING_DATA } from './seedData.mjs';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESIDENT_REPORT_WINDOW_MS = 10 * 60 * 1000;
const RESIDENT_REPORT_MAX = 5;
const residentReportBuckets = new Map();
const RESIDENT_CHAT_WINDOW_MS = 5 * 60 * 1000;
const RESIDENT_CHAT_MAX = 20;
const residentChatBuckets = new Map();

const ALLOWED_INCIDENT_CATEGORIES = new Set([
  'ascenseur',
  'surpresseur_eau',
  'electricite_eclairage',
  'porte_interphone',
  'plomberie_evacuation',
  'nettoyage_ordures',
  'securite_gardiennage',
  'autre',
]);
const ALLOWED_INCIDENT_PRIORITIES = new Set(['normale', 'elevee', 'urgente']);

const RESIDENT_ACTOR = {
  id: 'resident',
  username: 'resident',
  fullName: 'Résident',
  role: 'resident',
  isDefaultPassword: false,
};

let initPromise = null;
let cachedSessionSecret = null;

function getConnectionString() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    ''
  ).trim();
}

function getSql() {
  const conn = getConnectionString();
  if (!conn) return null;
  return neon(conn);
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function signToken(payload, secret) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      cookies[k] = v;
    }
  }
  return cookies;
}

function parsePayload(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

async function ensureInitialized(sql) {
  if (initPromise && cachedSessionSecret) {
    return cachedSessionSecret;
  }

  initPromise = (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS gest_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS gest_users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT NOT NULL,
        salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        is_default_password BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TEXT NOT NULL
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS gest_buildings (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TEXT NOT NULL
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS gest_audit_logs (
        id TEXT PRIMARY KEY,
        building_id TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        summary TEXT NOT NULL,
        amount_dzd DOUBLE PRECISION
      )
    `;

    // Shared session secret across serverless instances
    const genSecret = crypto.randomBytes(32).toString('hex');
    await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('session_secret', ${genSecret})
      ON CONFLICT (key) DO NOTHING
    `;
    const secretRows = await sql`SELECT value FROM gest_meta WHERE key = 'session_secret' LIMIT 1`;
    cachedSessionSecret = secretRows[0]?.value || genSecret;

    // One-time default Bureau users seed
    const userSeedLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('users_seeded', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (userSeedLock.length > 0) {
      const cntRows = await sql`SELECT COUNT(*)::int AS cnt FROM gest_users`;
      if ((cntRows[0]?.cnt || 0) === 0) {
        const now = new Date().toISOString();
        const defaults = [
          {
            id: 'usr-president',
            username: 'president',
            fullName: 'Président du Comité',
            role: 'president',
            password: process.env.SYNDIC_DEFAULT_PASSWORD || 'syndic2026',
          },
          {
            id: 'usr-tresorier',
            username: 'tresorier',
            fullName: 'Trésorier du Comité',
            role: 'treasurer',
            password: process.env.SYNDIC_TREASURER_PASSWORD || 'tresorier2026',
          },
          {
            id: 'usr-technique',
            username: 'technique',
            fullName: 'Responsable Technique',
            role: 'technical',
            password: process.env.SYNDIC_TECH_PASSWORD || 'tech2026',
          },
        ];
        for (const u of defaults) {
          const salt = crypto.randomBytes(16).toString('hex');
          const pwdHash = hashPassword(u.password, salt);
          await sql`
            INSERT INTO gest_users (id, username, full_name, role, salt, password_hash, is_default_password, created_at)
            VALUES (${u.id}, ${u.username}, ${u.fullName}, ${u.role}, ${salt}, ${pwdHash}, TRUE, ${now})
            ON CONFLICT (id) DO NOTHING
          `;
        }
      }
    }

    // One-time initial building seed (37 residents & 159 000 DZD)
    const bldgSeedLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('building_seeded', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (bldgSeedLock.length > 0) {
      const bCnt = await sql`SELECT COUNT(*)::int AS cnt FROM gest_buildings`;
      if ((bCnt[0]?.cnt || 0) === 0) {
        const bId = INITIAL_BUILDING_DATA.building?.id || 'bldg-e36';
        const now = new Date().toISOString();
        await sql`
          INSERT INTO gest_buildings (id, payload, updated_at)
          VALUES (${bId}, ${JSON.stringify(INITIAL_BUILDING_DATA)}::jsonb, ${now})
          ON CONFLICT (id) DO NOTHING
        `;
      }
    }

    // One-time carry-over of 2025 deficit balance (-50 250 DZD) into 2026 exercise
    const ran2025Lock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('ran_2025_50250_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (ran2025Lock.length > 0) {
      const bRows = await sql`SELECT id, payload FROM gest_buildings WHERE id = 'bldg-e36' LIMIT 1`;
      if (bRows[0]) {
        const state = parsePayload(bRows[0].payload);
        if (state && Array.isArray(state.transactions) && !state.transactions.some((t) => t.id === 'tx-ran-2025')) {
          const ranTx = {
            id: 'tx-ran-2025',
            date: '2026-01-01',
            type: 'depense',
            fund: 'courant',
            category: 'Report à Nouveau (Solde Antérieur)',
            amountDZD: 50250,
            description: 'Report à nouveau débiteur — Solde Exercice 2025 (-50 250 DZD)',
            referenceDoc: 'RAN-2025',
            paymentMethod: 'Espèces',
          };
          const nextState = {
            ...state,
            transactions: [...state.transactions, ranTx],
          };
          await sql`
            UPDATE gest_buildings
            SET payload = ${JSON.stringify(nextState)}::jsonb, updated_at = ${new Date().toISOString()}
            WHERE id = 'bldg-e36'
          `;
          await writeAuditLog(
            sql,
            'bldg-e36',
            { fullName: 'Système', role: 'president' },
            'ADD_EXPENSE',
            'transaction',
            'tx-ran-2025',
            ranTx.description,
            ranTx.amountDZD
          );
        }
      }
    }

    // One-time repair of +1 DZD offset caused by HTML5 min="1" step="50" / step="500" bug
    const roundStepFixLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('fix_step50_plus1_amounts_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (roundStepFixLock.length > 0) {
      const allBldgs = await sql`SELECT id, payload FROM gest_buildings`;
      for (const row of allBldgs) {
        const state = parsePayload(row.payload);
        if (!state) continue;
        let fixedCount = 0;
        const fixAmt = (n) => {
          const val = Number(n);
          if (Number.isInteger(val) && val > 50 && val % 50 === 1) {
            fixedCount += 1;
            return val - 1;
          }
          return val;
        };
        const nextTransactions = (state.transactions || []).map((tx) => {
          const nextAmt = fixAmt(tx.amountDZD);
          return nextAmt !== tx.amountDZD ? { ...tx, amountDZD: nextAmt } : tx;
        });
        const nextPayments = (state.payments || []).map((p) => {
          const nextAmt = fixAmt(p.amountDZD);
          return nextAmt !== p.amountDZD ? { ...p, amountDZD: nextAmt } : p;
        });
        const nextIncidents = (state.incidents || []).map((inc) => {
          let changed = false;
          const quotes = (inc.quotes || []).map((q) => {
            const nextQ = fixAmt(q.amountDZD);
            if (nextQ !== q.amountDZD) {
              changed = true;
              return { ...q, amountDZD: nextQ };
            }
            return q;
          });
          return changed ? { ...inc, quotes } : inc;
        });
        if (fixedCount > 0) {
          const nextState = {
            ...state,
            transactions: nextTransactions,
            payments: nextPayments,
            incidents: nextIncidents,
          };
          await sql`
            UPDATE gest_buildings
            SET payload = ${JSON.stringify(nextState)}::jsonb, updated_at = ${new Date().toISOString()}
            WHERE id = ${row.id}
          `;
          await writeAuditLog(
            sql,
            row.id,
            { fullName: 'Système', role: 'president' },
            'FIX_ROUND_AMOUNTS',
            'treasury',
            row.id,
            `Arrondi automatique de ${fixedCount} montant(s) décalé(s) de +1 DZD`
          );
        }
      }
    }

    // One-time sync of notice not-01 to reflect resolved elevator status (2/2 operational)
    const noticeSyncLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('notice_01_elevator_sync_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (noticeSyncLock.length > 0) {
      const bRows = await sql`SELECT id, payload FROM gest_buildings WHERE id = 'bldg-e36' LIMIT 1`;
      if (bRows[0]) {
        const state = parsePayload(bRows[0].payload);
        if (state && Array.isArray(state.notices)) {
          let changed = false;
          const nextNotices = state.notices.map((n) => {
            if (n.id !== 'not-01') return n;
            changed = true;
            return {
              ...n,
              title: "Remise en service de l'Ascenseur N°1 (Gauche)",
              type: 'info',
              date: '2026-11-23',
              message:
                "Suite au remplacement du contacteur de porte et du galet de guidage par la société de maintenance, l'ascenseur N°1 (Gauche) est de nouveau pleinement opérationnel. Les 2 cabines sont en service normal.",
            };
          });
          if (changed) {
            await sql`
              UPDATE gest_buildings
              SET payload = ${JSON.stringify({ ...state, notices: nextNotices })}::jsonb,
                  updated_at = ${new Date().toISOString()}
              WHERE id = 'bldg-e36'
            `;
          }
        }
      }
    }

    // One-time removal of preventive maintenance tasks across buildings
    const clearPrevLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('clear_preventive_tasks_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (clearPrevLock.length > 0) {
      const allBldgs = await sql`SELECT id, payload FROM gest_buildings`;
      for (const bRow of allBldgs) {
        const bState = parsePayload(bRow.payload);
        if (bState && Array.isArray(bState.preventiveTasks) && bState.preventiveTasks.length > 0) {
          await sql`
            UPDATE gest_buildings
            SET payload = ${JSON.stringify({ ...bState, preventiveTasks: [] })}::jsonb,
                updated_at = ${new Date().toISOString()}
            WHERE id = ${bRow.id}
          `;
        }
      }
    }

    // One-time fix for bldg-e36 elevator count (1 elevator, operational when no incident)
    const elevFixLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('elevator_count_fix_bldg_e36_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (elevFixLock.length > 0) {
      const bRows = await sql`SELECT id, payload FROM gest_buildings WHERE id = 'bldg-e36' LIMIT 1`;
      if (bRows[0]) {
        const bState = parsePayload(bRows[0].payload);
        if (bState && bState.building) {
          const openElevInc = (bState.incidents || []).filter(
            (i) => i.category === 'ascenseur' && i.status !== 'resolu'
          ).length;
          const nextState = {
            ...bState,
            building: {
              ...bState.building,
              hasElevator: true,
              elevatorCount: 1,
              elevatorStatus: openElevInc > 0 ? 'out_of_order' : 'operational',
            },
          };
          await sql`
            UPDATE gest_buildings
            SET payload = ${JSON.stringify(nextState)}::jsonb,
                updated_at = ${new Date().toISOString()}
            WHERE id = 'bldg-e36'
          `;
          await writeAuditLog(
            sql,
            'bldg-e36',
            { fullName: 'Système', role: 'president' },
            'UPDATE_BUILDING',
            'building',
            'bldg-e36',
            "Correction du nombre d'ascenseurs : 1 ascenseur"
          );
        }
      }
    }

    // One-time anonymize committee member names on default Bureau accounts
    const comiteUsersLock = await sql`
      INSERT INTO gest_meta (key, value)
      VALUES ('rename_syndic_to_comite_users_v1', '1')
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `;
    if (comiteUsersLock.length > 0) {
      await sql`UPDATE gest_users SET full_name = 'Président du Comité' WHERE username = 'president'`;
      await sql`UPDATE gest_users SET full_name = 'Trésorier du Comité' WHERE username = 'tresorier'`;
      await sql`UPDATE gest_users SET full_name = 'Responsable Technique' WHERE username = 'technique'`;
    }

    return cachedSessionSecret;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function writeAuditLog(sql, buildingId, actor, action, entityType, entityId, summary, amountDZD = null) {
  const id = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  await sql`
    INSERT INTO gest_audit_logs (id, building_id, timestamp, actor_name, actor_role, action, entity_type, entity_id, summary, amount_dzd)
    VALUES (
      ${id},
      ${buildingId},
      ${new Date().toISOString()},
      ${actor?.fullName || 'Système'},
      ${actor?.role || 'president'},
      ${action},
      ${entityType},
      ${entityId || null},
      ${summary},
      ${amountDZD !== undefined && amountDZD !== null ? Number(amountDZD) : null}
    )
  `;
}

function canFinance(role) {
  return role === 'president' || role === 'treasurer';
}

function canMaintenance(role) {
  return role === 'president' || role === 'technical';
}

function canGovernance(role) {
  return role === 'president' || role === 'treasurer' || role === 'technical';
}

function maskPhone(phone) {
  if (!phone || phone === '-') return '-';
  const clean = String(phone).trim();
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 4)} •• •• ${clean.slice(-2)}`;
}

function computeDefaultPin(aptId, idx) {
  let hash = (idx + 1) * 317;
  const s = String(aptId || '');
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) % 9000;
  }
  return String(1000 + (Math.abs(hash) % 9000));
}

function validateSafePhotoDataUrl(raw) {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length > 950000) return undefined;
  if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return undefined;
  return trimmed;
}

function isBureauRoleServer(role) {
  return role === 'president' || role === 'treasurer' || role === 'technical';
}

function hashTrackingCode(code) {
  return crypto.createHash('sha256').update(`gest-inc-track:${String(code || '').trim()}`).digest('hex');
}

function sanitizeIncidentForPublic(inc) {
  return {
    id: inc.id,
    title: inc.title,
    category: inc.category,
    location: inc.location,
    floor: inc.floor,
    priority: inc.priority,
    status: inc.status,
    reportedDate: inc.reportedDate,
    assignedVendor: inc.assignedVendor,
    resolvedDate: inc.resolvedDate,
    resolutionNotes: inc.resolutionNotes,
    description: '',
    photoUrl: undefined,
    reportedBy: 'Signalement confidentiel',
    reporterApartmentId: undefined,
    reporterPinVerified: Boolean(inc.reporterPinVerified),
    quotes: [],
    messages: [],
  };
}

function sanitizeIncidentForRequester(inc) {
  const { trackingCodeHash: _h, quotes: _q, ...rest } = inc;
  return {
    ...rest,
    quotes: [],
  };
}

function stripIncidentSecretsForBureau(inc) {
  const { trackingCodeHash: _h, ...rest } = inc;
  return rest;
}

function verifyIncidentChatAccess(request, actor, buildingId, incId, sessionSecret, explicitToken = '') {
  if (isBureauRoleServer(actor?.role)) return true;
  const headerToken =
    request.headers.get('x-incident-chat-token') ||
    explicitToken ||
    '';
  if (!headerToken) return false;
  const claims = verifyToken(String(headerToken).trim(), sessionSecret);
  return Boolean(
    claims &&
    claims.type === 'incident_chat' &&
    claims.incId === incId &&
    (!claims.buildingId || claims.buildingId === buildingId)
  );
}

function sanitizeDataForResident(data) {
  if (!data) return null;
  return {
    ...data,
    building: {
      ...data.building,
      doorCode: '•••••',
    },
    apartments: (data.apartments || []).map((apt) => ({
      ...apt,
      residentPin: undefined,
      resident: {
        ...apt.resident,
        birthDate: undefined,
        email: undefined,
        phone: maskPhone(apt.resident?.phone),
        aadlFolderNumber: apt.resident?.aadlFolderNumber ? '••-••••••' : undefined,
        emergencyContactName: undefined,
        emergencyContactPhone: undefined,
        keysNotes: undefined,
      },
      tenant: apt.tenant
        ? {
          name: apt.tenant.name,
          phone: maskPhone(apt.tenant.phone),
          startDate: apt.tenant.startDate,
        }
        : undefined,
    })),
    incidents: (data.incidents || []).map(sanitizeIncidentForPublic),
    transactions: (data.transactions || []).map((tx) => {
      if (tx.type === 'recette' && String(tx.id || '').startsWith('tx-rec-')) {
        return {
          ...tx,
          description: String(tx.description || '').replace(/\s*\([^)]+\)\s*$/, ''),
        };
      }
      return tx;
    }),
    payments: (data.payments || []).map((p) => ({
      ...p,
      residentName: 'Copropriétaire',
      collectedBy: 'Bureau du Comité',
    })),
    paymentDeclarations: [],
    badgeRequests: [],
    specialCalls: (data.specialCalls || []).map((sc) => ({
      ...sc,
      contributions: (sc.contributions || []).map((c) => ({
        ...c,
        residentName: 'Copropriétaire',
      })),
    })),
  };
}

function checkResidentReportRateLimit(request) {
  const ip =
    String(request.headers.get('x-forwarded-for') || '')
      .split(',')[0]
      .trim() ||
    request.headers.get('x-real-ip') ||
    'edge';
  const now = Date.now();
  const recent = (residentReportBuckets.get(ip) || []).filter((ts) => now - ts < RESIDENT_REPORT_WINDOW_MS);
  if (recent.length >= RESIDENT_REPORT_MAX) {
    residentReportBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  residentReportBuckets.set(ip, recent);
  return true;
}

function checkResidentChatRateLimit(request) {
  const ip =
    String(request.headers.get('x-forwarded-for') || '')
      .split(',')[0]
      .trim() ||
    request.headers.get('x-real-ip') ||
    'edge';
  const now = Date.now();
  const recent = (residentChatBuckets.get(ip) || []).filter((ts) => now - ts < RESIDENT_CHAT_WINDOW_MS);
  if (recent.length >= RESIDENT_CHAT_MAX) {
    residentChatBuckets.set(ip, recent);
    return false;
  }
  recent.push(now);
  residentChatBuckets.set(ip, recent);
  return true;
}

function computeNextDueDateServer(baseDateStr, frequency) {
  const base = new Date(baseDateStr);
  const d = isNaN(base.getTime()) ? new Date() : base;
  if (frequency === 'hebdomadaire') d.setDate(d.getDate() + 7);
  else if (frequency === 'mensuel') d.setMonth(d.getMonth() + 1);
  else if (frequency === 'trimestriel') d.setMonth(d.getMonth() + 3);
  else if (frequency === 'semestriel') d.setMonth(d.getMonth() + 6);
  else if (frequency === 'annuel') d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

async function readJsonBody(request, maxBytes = 4 * 1024 * 1024) {
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw new Error('Payload too large');
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error('Invalid JSON');
  }
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

async function getRequestActor(sql, request, sessionSecret) {
  const authHeader = request.headers.get('authorization') || '';
  let token = null;
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(request.headers.get('cookie'));
    token = cookies.gest_aadl_session || null;
  }
  if (!token) return RESIDENT_ACTOR;
  const payload = verifyToken(token, sessionSecret);
  if (!payload?.userId) return RESIDENT_ACTOR;
  const rows = await sql`
    SELECT id, username, full_name, role, is_default_password
    FROM gest_users
    WHERE id = ${payload.userId}
    LIMIT 1
  `;
  const row = rows[0];
  if (!row) return RESIDENT_ACTOR;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isDefaultPassword: Boolean(row.is_default_password),
  };
}

async function listBuildings(sql) {
  const rows = await sql`SELECT id, payload FROM gest_buildings ORDER BY CASE WHEN id = 'bldg-e36' THEN 0 ELSE 1 END, id ASC`;
  return rows.map((r) => {
    const b = parsePayload(r.payload)?.building || {};
    return {
      id: r.id,
      buildingNumber: b.buildingNumber,
      residenceName: b.residenceName,
      wilaya: b.wilaya,
      ilot: b.ilot,
    };
  });
}

async function getDefaultBuildingId(sql) {
  const rows = await sql`SELECT id FROM gest_buildings ORDER BY CASE WHEN id = 'bldg-e36' THEN 0 ELSE 1 END, id ASC LIMIT 1`;
  return rows[0]?.id || 'bldg-e36';
}

function cleanSyncPhoneServer(phone) {
  const raw = String(phone || '').trim();
  if (!raw || raw === '-' || raw.includes('•')) return '';
  return raw;
}

function normalizePhoneDigitsServer(phone) {
  const clean = cleanSyncPhoneServer(phone);
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  return digits.length >= 8 ? digits : '';
}

function normalizeMemberNameServer(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*(m\.|mr\.?|mme\.?|mlle\.?|dr\.?|pr\.?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function getAptContactPhoneServer(apt) {
  if (!apt) return '';
  const ownerPhone = cleanSyncPhoneServer(apt.resident?.phone);
  if (ownerPhone) return ownerPhone;
  return cleanSyncPhoneServer(apt.tenant?.phone);
}

function reconcileCommitteeStateServer(building, apartments) {
  const apts = Array.isArray(apartments) ? apartments : [];
  const rawC = building?.committee || {};
  const usedIds = new Set();

  const resolveApt = (role, explicitId, currentName, currentPhone, noteRe) => {
    if (explicitId === 'none' || explicitId === 'manual') return null;
    if (explicitId) {
      const byId = apts.find((a) => a.id === explicitId);
      if (byId) {
        usedIds.add(byId.id);
        return byId;
      }
    }
    const byRole = apts.find((a) => !usedIds.has(a.id) && a.resident?.syndicRole === role);
    if (byRole) {
      usedIds.add(byRole.id);
      return byRole;
    }
    const normName = normalizeMemberNameServer(currentName);
    if (normName) {
      const byName = apts.find(
        (a) => !usedIds.has(a.id) && normalizeMemberNameServer(a.resident?.name) === normName
      );
      if (byName) {
        usedIds.add(byName.id);
        return byName;
      }
    }
    const normPhone = normalizePhoneDigitsServer(currentPhone);
    if (normPhone) {
      const byPhone = apts.find(
        (a) => !usedIds.has(a.id) && normalizePhoneDigitsServer(getAptContactPhoneServer(a)) === normPhone
      );
      if (byPhone) {
        usedIds.add(byPhone.id);
        return byPhone;
      }
    }
    const byNotes = apts.find(
      (a) => !usedIds.has(a.id) && Boolean(a.resident?.isSyndicMember) && noteRe.test(String(a.notes || ''))
    );
    if (byNotes) {
      usedIds.add(byNotes.id);
      return byNotes;
    }
    return null;
  };

  const presCurrentName = rawC.president || building?.syndicPresident || '';
  const presCurrentPhone = rawC.presidentPhone || building?.syndicPhone || '';

  const presApt = resolveApt(
    'president',
    rawC.presidentApartmentId,
    presCurrentName,
    presCurrentPhone,
    /pr[eé]sident|responsable\s+du\s+b[aâ]timent/i
  );
  const treasApt = resolveApt(
    'treasurer',
    rawC.treasurerApartmentId,
    rawC.treasurer,
    rawC.treasurerPhone,
    /tr[eé]sorier|finance/i
  );
  const techApt = resolveApt(
    'technical',
    rawC.technicalLeadApartmentId,
    rawC.technicalLead,
    rawC.technicalLeadPhone,
    /technique|maintenance/i
  );

  const nextPres = String(presApt?.resident?.name || presCurrentName || '').trim();
  const nextPresPhone = getAptContactPhoneServer(presApt) || cleanSyncPhoneServer(presCurrentPhone);
  const nextTreas = String(treasApt?.resident?.name || rawC.treasurer || '').trim();
  const nextTreasPhone = getAptContactPhoneServer(treasApt) || cleanSyncPhoneServer(rawC.treasurerPhone);
  const nextTech = String(techApt?.resident?.name || rawC.technicalLead || '').trim();
  const nextTechPhone = getAptContactPhoneServer(techApt) || cleanSyncPhoneServer(rawC.technicalLeadPhone);

  const nextCommittee = {
    president: nextPres,
    presidentPhone: nextPresPhone,
    presidentApartmentId: presApt ? presApt.id : rawC.presidentApartmentId,
    treasurer: nextTreas,
    treasurerPhone: nextTreasPhone,
    treasurerApartmentId: treasApt ? treasApt.id : rawC.treasurerApartmentId,
    technicalLead: nextTech,
    technicalLeadPhone: nextTechPhone,
    technicalLeadApartmentId: techApt ? techApt.id : rawC.technicalLeadApartmentId,
  };

  const nextBuilding = {
    ...building,
    syndicPresident: nextPres,
    syndicPhone: nextPresPhone,
    committee: nextCommittee,
  };

  const nextApartments = apts.map((apt) => {
    const matchedRole =
      presApt?.id === apt.id
        ? 'president'
        : treasApt?.id === apt.id
          ? 'treasurer'
          : techApt?.id === apt.id
            ? 'technical'
            : undefined;
    if (!matchedRole) return apt;
    const rolePhone =
      matchedRole === 'president'
        ? nextPresPhone
        : matchedRole === 'treasurer'
          ? nextTreasPhone
          : nextTechPhone;
    return {
      ...apt,
      resident: {
        ...apt.resident,
        isSyndicMember: true,
        syndicRole: matchedRole,
        ...(!cleanSyncPhoneServer(apt.resident?.phone) && rolePhone ? { phone: rolePhone } : {}),
      },
    };
  });

  return { building: nextBuilding, apartments: nextApartments };
}

function applyCommitteeUpdateServer(nextBuildingInput, apartments) {
  const apts = Array.isArray(apartments) ? apartments : [];
  const rawC = nextBuildingInput.committee || {};
  const findApt = (aptId) =>
    aptId && aptId !== 'none' && aptId !== 'manual'
      ? apts.find((a) => a.id === aptId) || null
      : null;

  const presApt = findApt(rawC.presidentApartmentId);
  const treasApt = findApt(rawC.treasurerApartmentId);
  const techApt = findApt(rawC.technicalLeadApartmentId);

  const presName = String(
    nextBuildingInput.syndicPresident || rawC.president || presApt?.resident?.name || ''
  ).trim();
  const presPhone =
    cleanSyncPhoneServer(nextBuildingInput.syndicPhone || rawC.presidentPhone) ||
    getAptContactPhoneServer(presApt);

  const treasName =
    rawC.treasurerApartmentId === 'none'
      ? ''
      : String(rawC.treasurer || treasApt?.resident?.name || '').trim();
  const treasPhone =
    rawC.treasurerApartmentId === 'none'
      ? ''
      : cleanSyncPhoneServer(rawC.treasurerPhone) || getAptContactPhoneServer(treasApt);

  const techName =
    rawC.technicalLeadApartmentId === 'none'
      ? ''
      : String(rawC.technicalLead || techApt?.resident?.name || '').trim();
  const techPhone =
    rawC.technicalLeadApartmentId === 'none'
      ? ''
      : cleanSyncPhoneServer(rawC.technicalLeadPhone) || getAptContactPhoneServer(techApt);

  const syncedCommittee = {
    president: presName,
    presidentPhone: presPhone,
    presidentApartmentId: presApt ? presApt.id : rawC.presidentApartmentId || 'manual',
    treasurer: treasName,
    treasurerPhone: treasPhone,
    treasurerApartmentId: treasApt
      ? treasApt.id
      : rawC.treasurerApartmentId || (treasName ? 'manual' : 'none'),
    technicalLead: techName,
    technicalLeadPhone: techPhone,
    technicalLeadApartmentId: techApt
      ? techApt.id
      : rawC.technicalLeadApartmentId || (techName ? 'manual' : 'none'),
  };

  const syncedBuilding = {
    ...nextBuildingInput,
    syndicPresident: presName,
    syndicPhone: presPhone,
    committee: syncedCommittee,
  };

  const syncedApartments = apts.map((apt) => {
    if (presApt && apt.id === presApt.id) {
      return {
        ...apt,
        resident: {
          ...apt.resident,
          name: presName || apt.resident.name,
          phone: presPhone || apt.resident.phone,
          isSyndicMember: true,
          syndicRole: 'president',
        },
      };
    }
    if (treasApt && apt.id === treasApt.id) {
      return {
        ...apt,
        resident: {
          ...apt.resident,
          name: treasName || apt.resident.name,
          phone: treasPhone || apt.resident.phone,
          isSyndicMember: true,
          syndicRole: 'treasurer',
        },
      };
    }
    if (techApt && apt.id === techApt.id) {
      return {
        ...apt,
        resident: {
          ...apt.resident,
          name: techName || apt.resident.name,
          phone: techPhone || apt.resident.phone,
          isSyndicMember: true,
          syndicRole: 'technical',
        },
      };
    }
    if (apt.resident?.syndicRole) {
      const nextRes = { ...apt.resident, isSyndicMember: false };
      delete nextRes.syndicRole;
      return { ...apt, resident: nextRes };
    }
    return apt;
  });

  return { building: syncedBuilding, apartments: syncedApartments };
}

function applyApartmentUpdateServer(updatedAptInput, building, apartments) {
  const reconciled = reconcileCommitteeStateServer(building, apartments);
  const currentCommittee = { ...(reconciled.building.committee || {}) };

  const wasPresident = currentCommittee.presidentApartmentId === updatedAptInput.id;
  const wasTreasurer = currentCommittee.treasurerApartmentId === updatedAptInput.id;
  const wasTech = currentCommittee.technicalLeadApartmentId === updatedAptInput.id;
  const previousRole = wasPresident
    ? 'president'
    : wasTreasurer
      ? 'treasurer'
      : wasTech
        ? 'technical'
        : undefined;

  const explicitlyRemoved = updatedAptInput.resident?.isSyndicMember === false;
  const desiredRole = explicitlyRemoved
    ? undefined
    : updatedAptInput.resident?.syndicRole ?? previousRole;
  const aptName = String(updatedAptInput.resident?.name || '').trim();
  const aptPhone = getAptContactPhoneServer(updatedAptInput);

  if (wasPresident && desiredRole !== 'president') {
    currentCommittee.presidentApartmentId = 'none';
    currentCommittee.president = '';
    currentCommittee.presidentPhone = '';
  }
  if (wasTreasurer && desiredRole !== 'treasurer') {
    currentCommittee.treasurerApartmentId = 'none';
    currentCommittee.treasurer = '';
    currentCommittee.treasurerPhone = '';
  }
  if (wasTech && desiredRole !== 'technical') {
    currentCommittee.technicalLeadApartmentId = 'none';
    currentCommittee.technicalLead = '';
    currentCommittee.technicalLeadPhone = '';
  }

  if (desiredRole === 'president') {
    currentCommittee.presidentApartmentId = updatedAptInput.id;
    currentCommittee.president = aptName;
    currentCommittee.presidentPhone = aptPhone;
  } else if (desiredRole === 'treasurer') {
    currentCommittee.treasurerApartmentId = updatedAptInput.id;
    currentCommittee.treasurer = aptName;
    currentCommittee.treasurerPhone = aptPhone;
  } else if (desiredRole === 'technical') {
    currentCommittee.technicalLeadApartmentId = updatedAptInput.id;
    currentCommittee.technicalLead = aptName;
    currentCommittee.technicalLeadPhone = aptPhone;
  }

  const nextResident = {
    ...updatedAptInput.resident,
    isSyndicMember: desiredRole ? true : Boolean(updatedAptInput.resident?.isSyndicMember),
  };
  if (desiredRole) nextResident.syndicRole = desiredRole;
  else delete nextResident.syndicRole;

  const finalUpdatedApt = { ...updatedAptInput, resident: nextResident };
  const exists = reconciled.apartments.some((a) => a.id === finalUpdatedApt.id);
  const baseApts = exists
    ? reconciled.apartments.map((a) => (a.id === finalUpdatedApt.id ? finalUpdatedApt : a))
    : [...reconciled.apartments, finalUpdatedApt];

  const cleanedApts = baseApts.map((a) => {
    if (a.id !== finalUpdatedApt.id && desiredRole && a.resident?.syndicRole === desiredRole) {
      const r = { ...a.resident, isSyndicMember: false };
      delete r.syndicRole;
      return { ...a, resident: r };
    }
    return a;
  });

  const syncedBuilding = {
    ...reconciled.building,
    syndicPresident: currentCommittee.president || reconciled.building.syndicPresident,
    syndicPhone: currentCommittee.presidentApartmentId === 'none' ? '' : currentCommittee.presidentPhone,
    committee: currentCommittee,
  };

  return { apartment: finalUpdatedApt, building: syncedBuilding, apartments: cleanedApts };
}

async function syncDefaultBureauUsers(sql) {
  await sql`UPDATE gest_users SET full_name = 'Président du Comité' WHERE username = 'president'`;
  await sql`UPDATE gest_users SET full_name = 'Trésorier du Comité' WHERE username = 'tresorier'`;
  await sql`UPDATE gest_users SET full_name = 'Responsable Technique' WHERE username = 'technique'`;
}

async function getBuildingState(sql, buildingId) {
  const rows = await sql`SELECT payload FROM gest_buildings WHERE id = ${buildingId} LIMIT 1`;
  if (!rows[0]) return null;
  const parsed = parsePayload(rows[0].payload);
  if (!parsed) return null;
  const rawApartments = (parsed.apartments || []).map((apt, idx) => {
    const { type: _t, surfaceM2: _s, ...cleanApt } = apt || {};
    return {
      ...cleanApt,
      residentPin: apt?.residentPin || computeDefaultPin(apt?.id, idx),
    };
  });
  const synced = reconcileCommitteeStateServer(parsed.building || {}, rawApartments);
  return {
    ...parsed,
    building: synced.building,
    apartments: synced.apartments,
    paymentDeclarations: parsed.paymentDeclarations || [],
    badgeRequests: parsed.badgeRequests || [],
    specialCalls: parsed.specialCalls || [],
  };
}

async function saveBuildingState(sql, buildingId, nextState) {
  const payload = {
    ...nextState,
    building: {
      ...nextState.building,
      id: buildingId,
    },
  };
  await sql`
    INSERT INTO gest_buildings (id, payload, updated_at)
    VALUES (${buildingId}, ${JSON.stringify(payload)}::jsonb, ${new Date().toISOString()})
    ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at
  `;
  return payload;
}

export default {
  async fetch(request) {
    const reqUrl = new URL(request.url);
    const overridePath = reqUrl.searchParams.get('__path');
    const urlPath =
      overridePath !== null
        ? `/api/${overridePath.replace(/^\/+/, '')}`.replace(/\/+$/, '') || '/api'
        : reqUrl.pathname.replace(/\/+$/, '') || '/';
    const method = request.method || 'GET';

    const sql = getSql();
    if (!sql) {
      if (urlPath === '/api/health') {
        return jsonResponse(
          {
            ok: false,
            configured: false,
            error: 'Neon Postgres non configuré (DATABASE_URL manquant)',
          },
          503
        );
      }
      // Return non-JSON 503 so frontend gracefully falls back to localStorage mode until Neon is linked
      return new Response('Neon Postgres not configured', {
        status: 503,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    try {
      const sessionSecret = await ensureInitialized(sql);
      const actor = await getRequestActor(sql, request, sessionSecret);
      const buildingId = reqUrl.searchParams.get('buildingId') || (await getDefaultBuildingId(sql));

      // Health
      if (urlPath === '/api/health' && method === 'GET') {
        const bCnt = await sql`SELECT COUNT(*)::int AS cnt FROM gest_buildings`;
        return jsonResponse({
          ok: true,
          mode: 'neon-postgres',
          hasData: (bCnt[0]?.cnt || 0) > 0,
        });
      }

      // Auth
      if (urlPath === '/api/auth/status' && method === 'GET') {
        return jsonResponse({
          role: actor.role,
          user: {
            id: actor.id,
            username: actor.username,
            fullName: actor.fullName,
            role: actor.role,
          },
          isDefaultPassword: Boolean(actor.isDefaultPassword),
        });
      }

      if (urlPath === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(request);
        const cleanUser = String(body.username || 'president').trim().toLowerCase();
        const rows = await sql`
          SELECT id, username, full_name, role, salt, password_hash, is_default_password
          FROM gest_users
          WHERE LOWER(username) = ${cleanUser}
          LIMIT 1
        `;
        const row = rows[0];
        if (!row) {
          return jsonResponse({ error: 'Identifiant ou mot de passe incorrect.' }, 401);
        }
        const computed = hashPassword(String(body.password || ''), row.salt);
        const a = Buffer.from(computed, 'hex');
        const b = Buffer.from(row.password_hash, 'hex');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          return jsonResponse({ error: 'Identifiant ou mot de passe incorrect.' }, 401);
        }
        const token = signToken(
          { userId: row.id, role: row.role, exp: Date.now() + SESSION_TTL_MS },
          sessionSecret
        );
        return jsonResponse(
          {
            role: row.role,
            user: { id: row.id, username: row.username, fullName: row.full_name, role: row.role },
            isDefaultPassword: Boolean(row.is_default_password),
            token,
          },
          200,
          {
            'Set-Cookie': `gest_aadl_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
          }
        );
      }

      if (urlPath === '/api/auth/logout' && method === 'POST') {
        return jsonResponse(
          { role: 'resident' },
          200,
          { 'Set-Cookie': 'gest_aadl_session=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0' }
        );
      }

      if (urlPath === '/api/auth/password' && method === 'POST') {
        if (actor.role === 'resident') {
          return jsonResponse({ error: 'Accès réservé aux membres du Bureau.' }, 403);
        }
        const body = await readJsonBody(request);
        const rows = await sql`SELECT id, salt, password_hash FROM gest_users WHERE id = ${actor.id} LIMIT 1`;
        const row = rows[0];
        if (!row) return jsonResponse({ error: 'Compte introuvable.' }, 400);
        const currHash = hashPassword(String(body.currentPassword || ''), row.salt);
        if (currHash !== row.password_hash) {
          return jsonResponse({ error: 'Mot de passe actuel incorrect.' }, 400);
        }
        const nextPwd = String(body.newPassword || '').trim();
        if (nextPwd.length < 6) {
          return jsonResponse({ error: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' }, 400);
        }
        const newSalt = crypto.randomBytes(16).toString('hex');
        const newHash = hashPassword(nextPwd, newSalt);
        await sql`
          UPDATE gest_users
          SET salt = ${newSalt}, password_hash = ${newHash}, is_default_password = FALSE
          WHERE id = ${actor.id}
        `;
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'CHANGE_PASSWORD',
          'user',
          actor.id,
          `Mot de passe modifié pour @${actor.username}`
        );
        return jsonResponse({ ok: true });
      }

      // Users RBAC
      if (urlPath === '/api/users' && method === 'GET') {
        if (actor.role !== 'president') return jsonResponse({ error: 'Réservé au Président du Syndic.' }, 403);
        const users = await sql`
          SELECT id, username, full_name AS "fullName", role, created_at AS "createdAt"
          FROM gest_users
          ORDER BY created_at ASC
        `;
        return jsonResponse({ users });
      }

      if (urlPath === '/api/users' && method === 'POST') {
        if (actor.role !== 'president') return jsonResponse({ error: 'Réservé au Président du Syndic.' }, 403);
        const body = await readJsonBody(request);
        const cleanUsername = String(body.username || '').trim().toLowerCase();
        if (cleanUsername.length < 3) {
          return jsonResponse({ error: "L'identifiant doit contenir au moins 3 caractères." }, 400);
        }
        if (!['president', 'treasurer', 'technical'].includes(body.role)) {
          return jsonResponse({ error: 'Rôle invalide.' }, 400);
        }
        if (!body.password || String(body.password).trim().length < 6) {
          return jsonResponse({ error: 'Le mot de passe doit contenir au moins 6 caractères.' }, 400);
        }
        const existing = await sql`SELECT id FROM gest_users WHERE LOWER(username) = ${cleanUsername} LIMIT 1`;
        if (existing.length > 0) {
          return jsonResponse({ error: 'Cet identifiant existe déjà.' }, 400);
        }
        const id = `usr-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        const now = new Date().toISOString();
        const fullName = String(body.fullName || cleanUsername).trim();
        await sql`
          INSERT INTO gest_users (id, username, full_name, role, salt, password_hash, is_default_password, created_at)
          VALUES (${id}, ${cleanUsername}, ${fullName}, ${body.role}, ${salt}, ${hashPassword(String(body.password).trim(), salt)}, FALSE, ${now})
        `;
        await writeAuditLog(sql, buildingId, actor, 'CREATE_USER', 'user', id, `Création compte ${cleanUsername} (${body.role})`);
        return jsonResponse({ user: { id, username: cleanUsername, fullName, role: body.role, createdAt: now } }, 201);
      }

      if (urlPath.startsWith('/api/users/') && method === 'DELETE') {
        if (actor.role !== 'president') return jsonResponse({ error: 'Réservé au Président du Syndic.' }, 403);
        const targetId = decodeURIComponent(urlPath.slice('/api/users/'.length));
        if (targetId === actor.id) {
          return jsonResponse({ error: 'Impossible de supprimer votre propre compte actif.' }, 400);
        }
        const rows = await sql`SELECT id, username, role FROM gest_users WHERE id = ${targetId} LIMIT 1`;
        const target = rows[0];
        if (!target) return jsonResponse({ ok: false }, 404);
        if (target.role === 'president') {
          const pCnt = await sql`SELECT COUNT(*)::int AS cnt FROM gest_users WHERE role = 'president'`;
          if ((pCnt[0]?.cnt || 0) <= 1) {
            return jsonResponse({ error: 'Au moins un compte Président doit rester actif.' }, 400);
          }
        }
        await sql`DELETE FROM gest_users WHERE id = ${targetId}`;
        await writeAuditLog(sql, buildingId, actor, 'DELETE_USER', 'user', targetId, `Suppression compte ${target.username}`);
        return jsonResponse({ ok: true });
      }

      // Buildings & State
      if (urlPath === '/api/buildings' && method === 'GET') {
        return jsonResponse({ buildings: await listBuildings(sql) });
      }

      if (urlPath === '/api/buildings' && method === 'POST') {
        if (actor.role !== 'president') return jsonResponse({ error: 'Réservé au Président du Syndic.' }, 403);
        const body = await readJsonBody(request);
        if (!body?.data?.building) return jsonResponse({ error: 'Données bâtiment invalides.' }, 400);
        const newId = body.data.building.id || `bldg-${Date.now()}`;
        await saveBuildingState(sql, newId, body.data);
        await writeAuditLog(sql, newId, actor, 'BUILDING_SYNC', 'building', newId, `Création bâtiment ${body.data.building.buildingNumber}`);
        return jsonResponse({ ok: true, id: newId, buildings: await listBuildings(sql) }, 201);
      }

      if (urlPath === '/api/state' && method === 'GET') {
        const state = await getBuildingState(sql, buildingId);
        const payload =
          actor.role === 'resident'
            ? sanitizeDataForResident(state)
            : state
              ? { ...state, incidents: (state.incidents || []).map(stripIncidentSecretsForBureau) }
              : null;
        return jsonResponse({
          role: actor.role,
          buildingId,
          buildings: await listBuildings(sql),
          data: payload,
        });
      }

      if (urlPath === '/api/state/init' && method === 'POST') {
        const bCnt = await sql`SELECT COUNT(*)::int AS cnt FROM gest_buildings`;
        if ((bCnt[0]?.cnt || 0) > 0) {
          return jsonResponse({ ok: true, alreadyInitialized: true });
        }
        const body = await readJsonBody(request);
        if (!body?.data?.building || !Array.isArray(body?.data?.apartments)) {
          return jsonResponse({ error: 'Structure initiale invalide.' }, 400);
        }
        const targetId = body.data.building.id || 'bldg-e36';
        await saveBuildingState(sql, targetId, body.data);
        await writeAuditLog(sql, targetId, actor, 'BUILDING_SYNC', 'building', targetId, `Initialisation bâtiment ${body.data.building.buildingNumber}`);
        return jsonResponse({ ok: true, buildingId: targetId }, 201);
      }

      if (urlPath === '/api/state' && method === 'PUT') {
        if (actor.role !== 'president') {
          return jsonResponse({ error: 'Restauration/import réservé au Président du Syndic.' }, 403);
        }
        const body = await readJsonBody(request);
        if (!body?.data?.building || !Array.isArray(body?.data?.apartments)) {
          return jsonResponse({ error: 'Données invalides.' }, 400);
        }
        const targetId = body.buildingId || buildingId || body.data.building.id || 'bldg-e36';
        await saveBuildingState(sql, targetId, body.data);
        await writeAuditLog(sql, targetId, actor, 'BUILDING_SYNC', 'building', targetId, `Import / Restauration complète (${body.data.building.buildingNumber})`);
        return jsonResponse({ ok: true, savedAt: new Date().toISOString() });
      }

      // Building Info
      if (urlPath === '/api/building' && method === 'PUT') {
        if (actor.role !== 'president') return jsonResponse({ error: 'Réservé au Président.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const synced = applyCommitteeUpdateServer({ ...body.building, id: buildingId }, state.apartments || []);
        await saveBuildingState(sql, buildingId, {
          ...state,
          building: synced.building,
          apartments: synced.apartments,
        });
        await syncDefaultBureauUsers(sql, synced.building);
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_BUILDING',
          'building',
          buildingId,
          `Mise à jour paramètres & comité ${synced.building.buildingNumber}`
        );
        return jsonResponse({ ok: true, building: synced.building, apartments: synced.apartments });
      }

      // Apartments
      if (urlPath.startsWith('/api/apartments/') && method === 'PUT') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const apt = body.apartment;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !apt?.id) return jsonResponse({ error: 'Logement invalide.' }, 400);
        const synced = applyApartmentUpdateServer(apt, state.building || {}, state.apartments || []);
        await saveBuildingState(sql, buildingId, {
          ...state,
          building: synced.building,
          apartments: synced.apartments,
        });
        await syncDefaultBureauUsers(sql, synced.building);
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_APARTMENT',
          'apartment',
          synced.apartment.id,
          `Fiche ${synced.apartment.number} (${synced.apartment.resident?.name || ''}) modifiée`
        );
        return jsonResponse({
          ok: true,
          apartment: synced.apartment,
          building: synced.building,
          apartments: synced.apartments,
        });
      }

      // Payments
      if (urlPath === '/api/payments' && method === 'POST') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const body = await readJsonBody(request);
        const payment = body.payment;
        if (!payment?.id) return jsonResponse({ error: 'Paiement invalide.' }, 400);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const tx = {
          id: `tx-rec-${payment.id}`,
          date: String(payment.paymentDate || new Date().toISOString()).slice(0, 10),
          type: 'recette',
          fund: 'courant',
          category: 'Cotisations Copropriétaires',
          amountDZD: Number(payment.amountDZD),
          description: `Cotisation ${payment.month} - ${payment.apartmentNumber} (${payment.residentName})`,
          referenceDoc: payment.receiptNumber,
          paymentMethod: payment.paymentMethod,
        };
        await saveBuildingState(sql, buildingId, {
          ...state,
          payments: [payment, ...(state.payments || [])],
          transactions: [tx, ...(state.transactions || [])],
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'RECORD_PAYMENT',
          'payment',
          payment.id,
          `Encaissement ${payment.receiptNumber} — ${payment.apartmentNumber} (${payment.month})`,
          payment.amountDZD
        );
        return jsonResponse({ ok: true, payment, transaction: tx }, 201);
      }

      if (urlPath.startsWith('/api/payments/') && method === 'PUT') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const paymentId = decodeURIComponent(urlPath.slice('/api/payments/'.length));
        const body = await readJsonBody(request);
        const payment = body.payment;
        if (!paymentId || !payment || !Number.isFinite(Number(payment.amountDZD)) || Number(payment.amountDZD) <= 0) {
          return jsonResponse({ error: 'Cotisation ou montant invalide.' }, 400);
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const oldPayment = (state.payments || []).find((p) => p.id === paymentId);
        if (!oldPayment) return jsonResponse({ error: 'Cotisation introuvable.' }, 404);
        const updatedPayment = {
          ...oldPayment,
          ...payment,
          id: paymentId,
          amountDZD: Number(payment.amountDZD),
        };
        const updatedTx = {
          id: `tx-rec-${paymentId}`,
          date: String(updatedPayment.paymentDate || new Date().toISOString()).slice(0, 10),
          type: 'recette',
          fund: 'courant',
          category: 'Cotisations Copropriétaires',
          amountDZD: Number(updatedPayment.amountDZD),
          description: `Cotisation ${updatedPayment.month} - ${updatedPayment.apartmentNumber} (${updatedPayment.residentName})`,
          referenceDoc: updatedPayment.receiptNumber,
          paymentMethod: updatedPayment.paymentMethod,
        };
        const existingTxs = state.transactions || [];
        let matchedTx = false;
        const nextTransactions = existingTxs.map((t) => {
          const isMatch =
            t.id === `tx-rec-${paymentId}` ||
            Boolean(oldPayment.receiptNumber && t.type === 'recette' && t.referenceDoc === oldPayment.receiptNumber);
          if (isMatch) {
            matchedTx = true;
            return { ...t, ...updatedTx, id: t.id };
          }
          return t;
        });
        await saveBuildingState(sql, buildingId, {
          ...state,
          payments: (state.payments || []).map((p) => (p.id === paymentId ? updatedPayment : p)),
          transactions: matchedTx ? nextTransactions : [updatedTx, ...nextTransactions],
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_PAYMENT',
          'payment',
          paymentId,
          `Modification cotisation ${updatedPayment.receiptNumber} — ${updatedPayment.apartmentNumber} (${updatedPayment.month})`,
          updatedPayment.amountDZD
        );
        return jsonResponse({ ok: true, payment: updatedPayment, transaction: updatedTx });
      }

      if (urlPath.startsWith('/api/payments/') && method === 'DELETE') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const paymentId = decodeURIComponent(urlPath.slice('/api/payments/'.length));
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false, error: 'Bâtiment introuvable.' }, 404);
        const targetPayment = (state.payments || []).find((p) => p.id === paymentId);
        if (!targetPayment) return jsonResponse({ ok: false, error: 'Cotisation introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          payments: (state.payments || []).filter((p) => p.id !== paymentId),
          transactions: (state.transactions || []).filter(
            (t) =>
              t.id !== `tx-rec-${paymentId}` &&
              !(targetPayment.receiptNumber && t.type === 'recette' && t.referenceDoc === targetPayment.receiptNumber)
          ),
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'DELETE_PAYMENT',
          'payment',
          paymentId,
          `Suppression cotisation ${targetPayment.receiptNumber} — ${targetPayment.apartmentNumber} (${targetPayment.month})`,
          targetPayment.amountDZD
        );
        return jsonResponse({ ok: true });
      }

      // Transactions & Budget
      if (urlPath === '/api/transactions' && method === 'POST') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const body = await readJsonBody(request);
        if (!body?.transaction?.id) return jsonResponse({ error: 'Transaction invalide.' }, 400);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const cleanTx = {
          ...body.transaction,
          fund: body.transaction.fund || 'courant',
          amountDZD: Number(body.transaction.amountDZD),
        };
        await saveBuildingState(sql, buildingId, {
          ...state,
          transactions: [cleanTx, ...(state.transactions || [])],
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          cleanTx.type === 'recette' ? 'ADD_INCOME' : 'ADD_EXPENSE',
          'transaction',
          cleanTx.id,
          `${cleanTx.category} : ${cleanTx.description}`,
          cleanTx.amountDZD
        );
        return jsonResponse({ ok: true, transaction: cleanTx }, 201);
      }

      if (urlPath.startsWith('/api/transactions/') && method === 'PUT') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const txId = decodeURIComponent(urlPath.slice('/api/transactions/'.length));
        const body = await readJsonBody(request);
        const tx = body?.transaction;
        if (!txId || !tx || !Number.isFinite(Number(tx.amountDZD)) || Number(tx.amountDZD) <= 0) {
          return jsonResponse({ error: 'Opération ou montant invalide.' }, 400);
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const oldTx = (state.transactions || []).find((t) => t.id === txId);
        if (!oldTx) return jsonResponse({ error: 'Opération introuvable.' }, 404);
        const updatedTx = {
          ...oldTx,
          ...tx,
          id: txId,
          fund: tx.fund || oldTx.fund || 'courant',
          amountDZD: Number(tx.amountDZD),
        };
        const linkedPaymentId = txId.startsWith('tx-rec-') ? txId.slice(7) : null;
        const nextPayments = linkedPaymentId
          ? (state.payments || []).map((p) =>
            p.id === linkedPaymentId
              ? {
                ...p,
                amountDZD: updatedTx.amountDZD,
                paymentMethod: updatedTx.paymentMethod || p.paymentMethod,
                paymentDate: updatedTx.date || p.paymentDate,
              }
              : p
          )
          : state.payments || [];
        await saveBuildingState(sql, buildingId, {
          ...state,
          payments: nextPayments,
          transactions: (state.transactions || []).map((t) => (t.id === txId ? updatedTx : t)),
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_TRANSACTION',
          'transaction',
          txId,
          `Modification écriture : ${updatedTx.description}`,
          updatedTx.amountDZD
        );
        return jsonResponse({ ok: true, transaction: updatedTx });
      }

      if (urlPath.startsWith('/api/transactions/') && method === 'DELETE') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const txId = decodeURIComponent(urlPath.slice('/api/transactions/'.length));
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false, error: 'Bâtiment introuvable.' }, 404);
        const targetTx = (state.transactions || []).find((t) => t.id === txId);
        if (!targetTx) return jsonResponse({ ok: false, error: 'Opération introuvable.' }, 404);
        const linkedPaymentId = txId.startsWith('tx-rec-') ? txId.slice(7) : null;
        await saveBuildingState(sql, buildingId, {
          ...state,
          payments: linkedPaymentId
            ? (state.payments || []).filter((p) => p.id !== linkedPaymentId)
            : state.payments || [],
          transactions: (state.transactions || []).filter((t) => t.id !== txId),
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'DELETE_TRANSACTION',
          'transaction',
          txId,
          `Suppression écriture : ${targetTx.description}`,
          targetTx.amountDZD
        );
        return jsonResponse({ ok: true });
      }

      if (urlPath === '/api/budget' && method === 'PUT') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const plan = body.budgetPlan || [];
        await saveBuildingState(sql, buildingId, { ...state, budgetPlan: plan });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_BUDGET', 'budget', buildingId, 'Mise à jour du budget prévisionnel annuel');
        return jsonResponse({ ok: true, budgetPlan: plan });
      }

      // Uploads (inline DataURL stored safely in Postgres JSONB transaction)
      if (urlPath === '/api/uploads' && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request, 4 * 1024 * 1024);
        const rawDataUrl = String(body.dataUrl || '');
        const match = rawDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          return jsonResponse({ error: 'Format de fichier non autorisé (PNG, JPG, WEBP ou PDF uniquement).' }, 400);
        }
        const buf = Buffer.from(match[2], 'base64');
        if (buf.length > 2.5 * 1024 * 1024) {
          return jsonResponse({ error: 'Fichier trop volumineux (max 2,5 Mo).' }, 400);
        }
        const filename = String(body.filename || 'piece-jointe').split(/[/\\]/).pop() || 'piece-jointe';
        return jsonResponse({ ok: true, url: rawDataUrl, name: filename }, 201);
      }

      // Resident Public Incident Report
      if (urlPath === '/api/incidents/report' && method === 'POST') {
        if (!checkResidentReportRateLimit(request)) {
          return jsonResponse(
            { error: 'Trop de signalements récents. Veuillez patienter quelques minutes avant de réessayer.' },
            429
          );
        }
        const body = await readJsonBody(request);
        const raw = body?.report || body || {};
        const title = String(raw.title || '').trim().slice(0, 140);
        const location = String(raw.location || '').trim().slice(0, 120);
        const description = String(raw.description || '').trim().slice(0, 1000);
        const reportedBy = String(raw.reportedBy || '').trim().slice(0, 80);
        const category = ALLOWED_INCIDENT_CATEGORIES.has(raw.category) ? raw.category : 'autre';
        const priority = ALLOWED_INCIDENT_PRIORITIES.has(raw.priority) ? raw.priority : 'normale';
        const floorNum = Number.isFinite(Number(raw.floor)) ? Math.max(0, Math.min(30, Math.trunc(Number(raw.floor)))) : 0;

        if (title.length < 3) {
          return jsonResponse({ error: 'Veuillez indiquer un intitulé clair (au moins 3 caractères).' }, 400);
        }
        if (location.length < 2) {
          return jsonResponse({ error: 'Veuillez préciser le lieu ou la zone concernée.' }, 400);
        }

        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);

        const nowIso = new Date().toISOString();
        const effectiveReporter = reportedBy.length >= 2 ? reportedBy : 'Résident du bâtiment';
        const apartmentNumber = String(raw.apartmentNumber || '').trim().slice(0, 30);
        const rawAptId = String(raw.apartmentId || '').trim();
        const rawPin = String(raw.pin || '').trim();
        const matchedApt =
          (state.apartments || []).find((a) => a.id === rawAptId) ||
          (apartmentNumber ? (state.apartments || []).find((a) => a.number === apartmentNumber) : null);

        let reporterPinVerified = false;
        if (rawPin) {
          if (!matchedApt || String(matchedApt.residentPin || '').trim() !== rawPin) {
            return jsonResponse(
              {
                error:
                  'Code PIN du logement incorrect. Vérifiez votre code à 4 chiffres ou laissez le champ PIN vide pour recevoir un code de suivi.',
              },
              401
            );
          }
          reporterPinVerified = true;
        }

        const trackingCode = String(crypto.randomInt(100000, 999999));
        const trackingCodeHash = hashTrackingCode(trackingCode);

        const initialMessage = String(raw.initialMessage || '').trim().slice(0, 800);
        const photoUrl = validateSafePhotoDataUrl(raw.photoUrl);
        const openingText = initialMessage || description || `Signalement : ${title} (${location})`;

        const cleanIncident = {
          id: `inc-res-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          title,
          category,
          location,
          floor: floorNum,
          priority,
          status: 'signale',
          description,
          ...(photoUrl ? { photoUrl } : {}),
          reportedBy: effectiveReporter,
          ...(matchedApt ? { reporterApartmentId: matchedApt.id } : {}),
          reporterPinVerified,
          trackingCodeHash,
          reportedDate: nowIso,
          estimatedCostDZD: 0,
          quotes: [],
          messages: [
            {
              id: `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              senderRole: 'resident',
              senderName: effectiveReporter,
              ...(apartmentNumber ? { apartmentNumber } : {}),
              text: openingText,
              ...(photoUrl ? { photoUrl } : {}),
              timestamp: nowIso,
            },
          ],
        };

        await saveBuildingState(sql, buildingId, {
          ...state,
          incidents: [cleanIncident, ...(state.incidents || [])],
        });
        await writeAuditLog(
          sql,
          buildingId,
          { fullName: cleanIncident.reportedBy, role: 'resident' },
          'REPORT_INCIDENT',
          'incident',
          cleanIncident.id,
          `Signalement panne : ${cleanIncident.title} (${cleanIncident.location})`
        );
        const editToken = signToken(
          { type: 'msg_owner', msgId: cleanIncident.messages[0].id, exp: Date.now() + SESSION_TTL_MS },
          sessionSecret
        );
        const chatToken = signToken(
          {
            type: 'incident_chat',
            buildingId,
            incId: cleanIncident.id,
            exp: Date.now() + 180 * 24 * 60 * 60 * 1000,
          },
          sessionSecret
        );
        return jsonResponse(
          {
            ok: true,
            incident: sanitizeIncidentForRequester(cleanIncident),
            editToken,
            chatToken,
            trackingCode,
          },
          201
        );
      }

      // Incidents & Quotes
      if (urlPath === '/api/incidents' && method === 'POST') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Resp. Technique.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.incident?.id) return jsonResponse({ error: 'Incident invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          incidents: [body.incident, ...(state.incidents || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'REPORT_INCIDENT', 'incident', body.incident.id, `Signalement panne : ${body.incident.title} (${body.incident.location})`);
        return jsonResponse({ ok: true, incident: body.incident }, 201);
      }

      const incQuoteSelectMatch = urlPath.match(/^\/api\/incidents\/([^/]+)\/quotes\/([^/]+)\/select$/);
      if (incQuoteSelectMatch && method === 'PATCH') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const incId = decodeURIComponent(incQuoteSelectMatch[1]);
        const quoteId = decodeURIComponent(incQuoteSelectMatch[2]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        let updatedInc = null;
        let pickedQuote = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          const quotes = (inc.quotes || []).map((q) => ({ ...q, selected: q.id === quoteId }));
          pickedQuote = quotes.find((q) => q.id === quoteId);
          updatedInc = {
            ...inc,
            quotes,
            assignedVendor: pickedQuote ? pickedQuote.vendorName : inc.assignedVendor,
            estimatedCostDZD: pickedQuote ? pickedQuote.amountDZD : inc.estimatedCostDZD,
          };
          return updatedInc;
        });
        if (!updatedInc) return jsonResponse({ ok: false }, 404);
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'SELECT_QUOTE',
          'incident',
          incId,
          `Devis retenu : ${pickedQuote?.vendorName || quoteId}`,
          pickedQuote?.amountDZD || null
        );
        return jsonResponse({ ok: true, incident: updatedInc });
      }

      const incQuoteMatch = urlPath.match(/^\/api\/incidents\/([^/]+)\/quotes$/);
      if (incQuoteMatch && method === 'POST') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const incId = decodeURIComponent(incQuoteMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.quote) return jsonResponse({ ok: false }, 404);
        let updatedInc = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = { ...inc, quotes: [...(inc.quotes || []), body.quote] };
          return updatedInc;
        });
        if (!updatedInc) return jsonResponse({ ok: false }, 404);
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(sql, buildingId, actor, 'ADD_QUOTE', 'incident', incId, `Devis ajouté (${body.quote.vendorName})`, body.quote.amountDZD);
        return jsonResponse({ ok: true, incident: updatedInc });
      }

      const incUnlockChatMatch = urlPath.match(/^\/api\/incidents\/([^/]+)\/unlock-chat$/);
      if (incUnlockChatMatch && method === 'POST') {
        if (!checkResidentChatRateLimit(request)) {
          return jsonResponse(
            { error: 'Trop de tentatives récentes. Veuillez patienter quelques minutes.' },
            429
          );
        }
        const incId = decodeURIComponent(incUnlockChatMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const target = (state.incidents || []).find((inc) => inc.id === incId);
        if (!target) return jsonResponse({ error: 'Incident introuvable.' }, 404);

        let authorized = isBureauRoleServer(actor.role);
        const rawTracking = String(body?.trackingCode || '').replace(/\D/g, '').trim();
        const rawAptId = String(body?.apartmentId || '').trim();
        const rawPin = String(body?.pin || '').trim();

        if (!authorized && rawTracking && target.trackingCodeHash) {
          const candidateHash = Buffer.from(hashTrackingCode(rawTracking), 'hex');
          const expectedHash = Buffer.from(String(target.trackingCodeHash), 'hex');
          if (
            candidateHash.length === expectedHash.length &&
            crypto.timingSafeEqual(candidateHash, expectedHash)
          ) {
            authorized = true;
          }
        }

        if (!authorized && rawAptId && rawPin) {
          const apt = (state.apartments || []).find((a) => a.id === rawAptId);
          if (
            apt &&
            String(apt.residentPin || '').trim() === rawPin &&
            target.reporterApartmentId === apt.id &&
            target.reporterPinVerified
          ) {
            authorized = true;
          }
        }

        if (!authorized) {
          return jsonResponse(
            {
              error:
                'Accès refusé : cette discussion est confidentielle entre le résident demandeur et le Syndic (code de suivi ou PIN non reconnu pour ce signalement).',
            },
            403
          );
        }

        const chatToken = signToken(
          {
            type: 'incident_chat',
            buildingId,
            incId: target.id,
            exp: Date.now() + 180 * 24 * 60 * 60 * 1000,
          },
          sessionSecret
        );
        return jsonResponse({
          ok: true,
          chatToken,
          incident: isBureauRoleServer(actor.role)
            ? stripIncidentSecretsForBureau(target)
            : sanitizeIncidentForRequester(target),
        });
      }

      const incMessagesMatch = urlPath.match(/^\/api\/incidents\/([^/]+)\/messages$/);
      if (incMessagesMatch && method === 'GET') {
        const incId = decodeURIComponent(incMessagesMatch[1]);
        const queryToken = reqUrl.searchParams.get('chatToken') || '';
        if (!verifyIncidentChatAccess(request, actor, buildingId, incId, sessionSecret, queryToken)) {
          return jsonResponse(
            {
              ok: false,
              locked: true,
              error:
                'Canal sécurisé : seuls le demandeur et le Bureau du Syndic peuvent consulter cette discussion.',
            },
            403
          );
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false, error: 'Bâtiment introuvable.' }, 404);
        const target = (state.incidents || []).find((inc) => inc.id === incId);
        if (!target) return jsonResponse({ ok: false, error: 'Incident introuvable.' }, 404);
        return jsonResponse({
          ok: true,
          messages: target.messages || [],
          description: target.description || '',
          photoUrl: target.photoUrl,
          reportedBy: target.reportedBy,
          status: target.status,
          assignedVendor: target.assignedVendor,
          resolutionNotes: target.resolutionNotes,
        });
      }

      if (incMessagesMatch && method === 'POST') {
        const incId = decodeURIComponent(incMessagesMatch[1]);
        const body = await readJsonBody(request);
        if (!verifyIncidentChatAccess(request, actor, buildingId, incId, sessionSecret, body?.chatToken)) {
          return jsonResponse(
            {
              error:
                'Canal sécurisé : seuls le demandeur et le Bureau du Syndic peuvent participer à cette discussion.',
            },
            403
          );
        }
        if (actor.role === 'resident' && !checkResidentChatRateLimit(request)) {
          return jsonResponse(
            { error: 'Trop de messages envoyés récemment. Veuillez patienter quelques instants.' },
            429
          );
        }
        const photoUrl = validateSafePhotoDataUrl(body?.photoUrl);
        const text = String(body?.text || '').trim().slice(0, 800) || (photoUrl ? '📷 Photo jointe' : '');
        if (!text) {
          return jsonResponse({ error: 'Veuillez saisir un message ou joindre une photo.' }, 400);
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const existingInc = (state.incidents || []).find((inc) => inc.id === incId);
        if (!existingInc) return jsonResponse({ error: 'Incident introuvable.' }, 404);

        const aptNum = String(body?.apartmentNumber || '').trim().slice(0, 30);
        const rawSender = String(body?.senderName || '').trim().slice(0, 80);
        const isBureauSender = isBureauRoleServer(actor.role);
        const senderRole = isBureauSender ? actor.role : 'resident';
        const senderName = isBureauSender
          ? actor.fullName
          : rawSender.length >= 2
            ? rawSender
            : aptNum
              ? `Résident (${aptNum})`
              : 'Résident';

        const newMessage = {
          id: `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          senderRole,
          senderName,
          ...(!isBureauSender && aptNum ? { apartmentNumber: aptNum } : {}),
          text,
          ...(photoUrl ? { photoUrl } : {}),
          timestamp: new Date().toISOString(),
        };

        let updatedInc = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = {
            ...inc,
            messages: [...(inc.messages || []), newMessage].slice(-200),
          };
          return updatedInc;
        });

        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          isBureauSender ? actor : { fullName: senderName, role: 'resident' },
          'INCIDENT_MESSAGE',
          'incident',
          incId,
          `Message panne "${existingInc.title}" : ${text.slice(0, 80)}`
        );
        const editToken = !isBureauSender
          ? signToken({ type: 'msg_owner', msgId: newMessage.id, exp: Date.now() + SESSION_TTL_MS }, sessionSecret)
          : undefined;
        const safeOutInc = isBureauSender
          ? stripIncidentSecretsForBureau(updatedInc)
          : sanitizeIncidentForRequester(updatedInc);
        return jsonResponse(
          { ok: true, message: newMessage, incident: safeOutInc, ...(editToken ? { editToken } : {}) },
          201
        );
      }

      if (incMessagesMatch && method === 'DELETE') {
        if (!canMaintenance(actor.role)) {
          return jsonResponse({ error: 'Vidage de discussion réservé au Président ou Resp. Technique.' }, 403);
        }
        const incId = decodeURIComponent(incMessagesMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        let updatedInc = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = { ...inc, messages: [] };
          return updatedInc;
        });
        if (!updatedInc) return jsonResponse({ error: 'Incident introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'CLEAR_DISCUSSION',
          'incident',
          incId,
          `Discussion vidée sur "${updatedInc.title}"`
        );
        return jsonResponse({ ok: true, incident: updatedInc });
      }

      const incMsgItemMatch = urlPath.match(/^\/api\/incidents\/([^/]+)\/messages\/([^/]+)$/);
      if (incMsgItemMatch && method === 'PUT') {
        const incId = decodeURIComponent(incMsgItemMatch[1]);
        const msgId = decodeURIComponent(incMsgItemMatch[2]);
        const body = await readJsonBody(request);
        const text = String(body?.text || '').trim().slice(0, 800);
        if (!text) return jsonResponse({ error: 'Veuillez saisir un message.' }, 400);

        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const existingInc = (state.incidents || []).find((inc) => inc.id === incId);
        if (!existingInc) return jsonResponse({ error: 'Incident introuvable.' }, 404);
        const targetMsg = (existingInc.messages || []).find((m) => m.id === msgId);
        if (!targetMsg) return jsonResponse({ error: 'Message introuvable.' }, 404);

        const tokenClaims = body?.editToken ? verifyToken(String(body.editToken), sessionSecret) : null;
        const hasChatAccess = verifyIncidentChatAccess(request, actor, buildingId, incId, sessionSecret, body?.chatToken);
        const isOwnerViaToken =
          hasChatAccess &&
          tokenClaims?.type === 'msg_owner' &&
          tokenClaims?.msgId === msgId &&
          targetMsg.senderRole === 'resident';
        if (!canMaintenance(actor.role) && !isOwnerViaToken) {
          return jsonResponse({ error: 'Modification réservée à l’auteur ou au Syndic.' }, 403);
        }

        let updatedInc = null;
        const nowIso = new Date().toISOString();
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = {
            ...inc,
            messages: (inc.messages || []).map((m) =>
              m.id === msgId ? { ...m, text, editedAt: nowIso } : m
            ),
          };
          return updatedInc;
        });
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          canMaintenance(actor.role) ? actor : { fullName: targetMsg.senderName, role: 'resident' },
          'EDIT_INCIDENT_MESSAGE',
          'incident',
          incId,
          `Message modifié dans "${existingInc.title}" : ${text.slice(0, 80)}`
        );
        return jsonResponse({
          ok: true,
          incident: canMaintenance(actor.role)
            ? stripIncidentSecretsForBureau(updatedInc)
            : sanitizeIncidentForRequester(updatedInc),
        });
      }

      if (incMsgItemMatch && method === 'DELETE') {
        const incId = decodeURIComponent(incMsgItemMatch[1]);
        const msgId = decodeURIComponent(incMsgItemMatch[2]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const existingInc = (state.incidents || []).find((inc) => inc.id === incId);
        if (!existingInc) return jsonResponse({ error: 'Incident introuvable.' }, 404);
        const targetMsg = (existingInc.messages || []).find((m) => m.id === msgId);
        if (!targetMsg) return jsonResponse({ error: 'Message introuvable.' }, 404);

        const queryToken = reqUrl.searchParams.get('editToken') || '';
        const queryChatToken = reqUrl.searchParams.get('chatToken') || '';
        const hasChatAccess = verifyIncidentChatAccess(request, actor, buildingId, incId, sessionSecret, queryChatToken);
        const tokenClaims = queryToken ? verifyToken(queryToken, sessionSecret) : null;
        const isOwnerViaToken =
          hasChatAccess &&
          tokenClaims?.type === 'msg_owner' &&
          tokenClaims?.msgId === msgId &&
          targetMsg.senderRole === 'resident';
        if (!canMaintenance(actor.role) && !isOwnerViaToken) {
          return jsonResponse({ error: 'Suppression réservée à l’auteur ou au Syndic.' }, 403);
        }

        let updatedInc = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = {
            ...inc,
            messages: (inc.messages || []).filter((m) => m.id !== msgId),
          };
          return updatedInc;
        });
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          canMaintenance(actor.role) ? actor : { fullName: targetMsg.senderName, role: 'resident' },
          'DELETE_INCIDENT_MESSAGE',
          'incident',
          incId,
          `Message supprimé dans "${existingInc.title}"`
        );
        return jsonResponse({
          ok: true,
          incident: canMaintenance(actor.role)
            ? stripIncidentSecretsForBureau(updatedInc)
            : sanitizeIncidentForRequester(updatedInc),
        });
      }

      const incItemMatch = urlPath.match(/^\/api\/incidents\/([^/]+)$/);
      if (incItemMatch && method === 'PUT') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const incId = decodeURIComponent(incItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.incident;
        if (!patch || !String(patch.title || '').trim()) {
          return jsonResponse({ error: 'Intitulé invalide.' }, 400);
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        let updatedInc = null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          updatedInc = {
            ...inc,
            title: String(patch.title).trim(),
            category: patch.category || inc.category,
            location: String(patch.location ?? inc.location).trim(),
            floor: Number.isFinite(Number(patch.floor)) ? Number(patch.floor) : inc.floor,
            priority: patch.priority || inc.priority,
            description: String(patch.description ?? inc.description ?? '').trim(),
            reportedBy: String(patch.reportedBy ?? inc.reportedBy).trim() || inc.reportedBy,
            assignedVendor: patch.assignedVendor !== undefined ? patch.assignedVendor : inc.assignedVendor,
            estimatedCostDZD:
              patch.estimatedCostDZD !== undefined ? Number(patch.estimatedCostDZD) : inc.estimatedCostDZD,
          };
          return updatedInc;
        });
        if (!updatedInc) return jsonResponse({ error: 'Incident introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, incidents: nextIncidents });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_INCIDENT',
          'incident',
          incId,
          `Modification panne : ${updatedInc.title}`
        );
        return jsonResponse({ ok: true, incident: updatedInc });
      }

      if (incItemMatch && method === 'DELETE') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const incId = decodeURIComponent(incItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false, error: 'Bâtiment introuvable.' }, 404);
        const targetInc = (state.incidents || []).find((inc) => inc.id === incId);
        if (!targetInc) return jsonResponse({ ok: false, error: 'Incident introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          incidents: (state.incidents || []).filter((inc) => inc.id !== incId),
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'DELETE_INCIDENT',
          'incident',
          incId,
          `Suppression panne & discussion : ${targetInc.title}`
        );
        return jsonResponse({ ok: true });
      }

      const incPatchMatch = urlPath.match(/^\/api\/incidents\/([^/]+)$/);
      if (incPatchMatch && method === 'PATCH') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const incId = decodeURIComponent(incPatchMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        let updatedInc = null;
        const statusMsgText =
          body.status === 'resolu'
            ? `Panne résolue${body.resolutionNotes ? ` : ${body.resolutionNotes}` : '.'}`
            : body.status === 'en_cours'
              ? 'Signalement pris en charge — intervention en cours.'
              : null;
        const nextIncidents = (state.incidents || []).map((inc) => {
          if (inc.id !== incId) return inc;
          const nextMessages = statusMsgText
            ? [
              ...(inc.messages || []),
              {
                id: `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
                senderRole: actor.role,
                senderName: actor.fullName,
                text: statusMsgText,
                timestamp: new Date().toISOString(),
              },
            ].slice(-200)
            : inc.messages || [];
          updatedInc = {
            ...inc,
            status: body.status,
            actualCostDZD: body.actualCost !== undefined ? Number(body.actualCost) : inc.actualCostDZD,
            resolvedDate: body.status === 'resolu' ? new Date().toISOString() : inc.resolvedDate,
            resolutionNotes: body.resolutionNotes || inc.resolutionNotes,
            messages: nextMessages,
          };
          return updatedInc;
        });
        if (!updatedInc) return jsonResponse({ ok: false }, 404);
        let createdTx = null;
        let nextTxs = state.transactions || [];
        if (body.status === 'resolu' && body.actualCost && Number(body.actualCost) > 0) {
          createdTx = {
            id: `tx-inc-${incId}-${Date.now()}`,
            date: new Date().toISOString().slice(0, 10),
            type: 'depense',
            fund: 'courant',
            category:
              updatedInc.category === 'ascenseur'
                ? 'Maintenance Ascenseurs'
                : updatedInc.category === 'surpresseur_eau'
                  ? 'Réparation Bâche à Eau / Surpresseur'
                  : 'Achat Fournitures & Ampoules',
            amountDZD: Number(body.actualCost),
            description: `Réparation clôturée : ${updatedInc.title}`,
            paymentMethod: 'Espèces',
          };
          nextTxs = [createdTx, ...nextTxs];
        }
        await saveBuildingState(sql, buildingId, {
          ...state,
          incidents: nextIncidents,
          transactions: nextTxs,
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          body.status === 'resolu' ? 'RESOLVE_INCIDENT' : 'UPDATE_INCIDENT',
          'incident',
          incId,
          `Incident "${updatedInc.title}" -> ${body.status}`,
          body.actualCost || null
        );
        return jsonResponse({ ok: true, incident: updatedInc, transaction: createdTx });
      }

      // Preventive Maintenance
      if (urlPath === '/api/preventive' && method === 'POST') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Resp. Technique.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.task?.id) return jsonResponse({ error: 'Tâche invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          preventiveTasks: [body.task, ...(state.preventiveTasks || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'ADD_PREVENTIVE', 'preventive', body.task.id, `Nouvelle tâche préventive : ${body.task.title}`);
        return jsonResponse({ ok: true, task: body.task }, 201);
      }

      const prevCompleteMatch = urlPath.match(/^\/api\/preventive\/([^/]+)\/complete$/);
      if (prevCompleteMatch && method === 'POST') {
        if (!canMaintenance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const taskId = decodeURIComponent(prevCompleteMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        let updatedTask = null;
        const nextTasks = (state.preventiveTasks || []).map((task) => {
          if (task.id !== taskId) return task;
          updatedTask = {
            ...task,
            lastDoneDate: body.performedDate,
            nextDueDate: computeNextDueDateServer(body.performedDate, task.frequency),
            history: [
              { date: body.performedDate, performedBy: body.performedBy, costDZD: Number(body.costDZD) || 0, notes: body.notes },
              ...(task.history || []),
            ],
          };
          return updatedTask;
        });
        if (!updatedTask) return jsonResponse({ ok: false }, 404);
        let createdTx = null;
        let nextTxs = state.transactions || [];
        if (body.costDZD && Number(body.costDZD) > 0) {
          createdTx = {
            id: `tx-prev-${taskId}-${Date.now()}`,
            date: body.performedDate,
            type: 'depense',
            fund: 'courant',
            category:
              updatedTask.equipment === 'ascenseur'
                ? 'Maintenance Ascenseurs'
                : updatedTask.equipment === 'surpresseur_eau'
                  ? 'Réparation Bâche à Eau / Surpresseur'
                  : updatedTask.equipment === 'porte_interphone'
                    ? 'Serrurerie & Interphone'
                    : 'Achat Fournitures & Ampoules',
            amountDZD: Number(body.costDZD),
            description: `Entretien préventif : ${updatedTask.title} (${body.performedBy})`,
            paymentMethod: 'Espèces',
          };
          nextTxs = [createdTx, ...nextTxs];
        }
        await saveBuildingState(sql, buildingId, {
          ...state,
          preventiveTasks: nextTasks,
          transactions: nextTxs,
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'COMPLETE_PREVENTIVE',
          'preventive',
          taskId,
          `Entretien validé : ${updatedTask.title} (${body.performedBy})`,
          body.costDZD || null
        );
        return jsonResponse({ ok: true, task: updatedTask, transaction: createdTx });
      }

      // Governance: Notices, Votes, Minutes, House Rules, Vendors
      if (urlPath === '/api/notices' && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.notice?.id) return jsonResponse({ error: 'Avis invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          notices: [body.notice, ...(state.notices || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'ADD_NOTICE', 'notice', body.notice.id, `Avis publié : ${body.notice.title}`);
        return jsonResponse({ ok: true, notice: body.notice }, 201);
      }

      const noticeItemMatch = urlPath.match(/^\/api\/notices\/([^/]+)$/);
      if (noticeItemMatch && method === 'PUT') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const noticeId = decodeURIComponent(noticeItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.notice;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !patch) return jsonResponse({ error: 'Avis invalide.' }, 400);
        let updatedNotice = null;
        const nextNotices = (state.notices || []).map((n) => {
          if (n.id !== noticeId) return n;
          updatedNotice = { ...n, ...patch, id: noticeId };
          return updatedNotice;
        });
        if (!updatedNotice) return jsonResponse({ error: 'Avis introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, notices: nextNotices });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_NOTICE', 'notice', noticeId, `Avis modifié : ${updatedNotice.title}`);
        return jsonResponse({ ok: true, notice: updatedNotice });
      }

      if (noticeItemMatch && method === 'DELETE') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const noticeId = decodeURIComponent(noticeItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const target = (state.notices || []).find((n) => n.id === noticeId);
        if (!target) return jsonResponse({ ok: false, error: 'Avis introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          notices: (state.notices || []).filter((n) => n.id !== noticeId),
        });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_NOTICE', 'notice', noticeId, `Avis supprimé : ${target.title}`);
        return jsonResponse({ ok: true });
      }

      if (urlPath === '/api/votes' && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.vote?.id) return jsonResponse({ error: 'Vote invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          votes: [body.vote, ...(state.votes || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'CREATE_VOTE', 'vote', body.vote.id, `Vote AG ouvert : ${body.vote.title}`);
        return jsonResponse({ ok: true, vote: body.vote }, 201);
      }

      const voteItemMatch = urlPath.match(/^\/api\/votes\/([^/]+)$/);
      if (voteItemMatch && method === 'PUT') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const voteId = decodeURIComponent(voteItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.vote;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !patch) return jsonResponse({ error: 'Vote invalide.' }, 400);
        let updatedVote = null;
        const nextVotes = (state.votes || []).map((v) => {
          if (v.id !== voteId) return v;
          updatedVote = {
            ...v,
            title: patch.title ?? v.title,
            description: patch.description ?? v.description,
            endDate: patch.endDate ?? v.endDate,
            options: Array.isArray(patch.options)
              ? patch.options.map((po, idx) => ({
                id: po.id || v.options[idx]?.id || `opt-${idx + 1}`,
                label: po.label,
                votes: v.options.find((vo) => vo.id === po.id)?.votes ?? po.votes ?? 0,
              }))
              : v.options,
          };
          return updatedVote;
        });
        if (!updatedVote) return jsonResponse({ error: 'Vote introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, votes: nextVotes });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_VOTE', 'vote', voteId, `Vote modifié : ${updatedVote.title}`);
        return jsonResponse({ ok: true, vote: updatedVote });
      }

      if (voteItemMatch && method === 'DELETE') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const voteId = decodeURIComponent(voteItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const target = (state.votes || []).find((v) => v.id === voteId);
        if (!target) return jsonResponse({ ok: false, error: 'Vote introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          votes: (state.votes || []).filter((v) => v.id !== voteId),
        });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_VOTE', 'vote', voteId, `Vote supprimé : ${target.title}`);
        return jsonResponse({ ok: true });
      }

      const voteToggleMatch = urlPath.match(/^\/api\/votes\/([^/]+)\/toggle$/);
      if (voteToggleMatch && method === 'PATCH') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const voteId = decodeURIComponent(voteToggleMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        let updatedVote = null;
        const nextVotes = (state.votes || []).map((v) => {
          if (v.id !== voteId) return v;
          updatedVote = { ...v, status: v.status === 'active' ? 'closed' : 'active' };
          return updatedVote;
        });
        if (!updatedVote) return jsonResponse({ ok: false }, 404);
        await saveBuildingState(sql, buildingId, { ...state, votes: nextVotes });
        await writeAuditLog(sql, buildingId, actor, 'TOGGLE_VOTE', 'vote', voteId, `Vote "${updatedVote.title}" -> ${updatedVote.status}`);
        return jsonResponse({ ok: true, vote: updatedVote });
      }

      const voteCastMatch = urlPath.match(/^\/api\/votes\/([^/]+)\/cast$/);
      if (voteCastMatch && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const voteId = decodeURIComponent(voteCastMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Vote introuvable.' }, 400);
        const targetVote = (state.votes || []).find((v) => v.id === voteId);
        if (!targetVote) return jsonResponse({ error: 'Vote introuvable.' }, 400);
        if ((targetVote.votedApartments || []).includes(body.apartmentId)) {
          return jsonResponse({ error: 'Ce logement a déjà exprimé son vote pour cette consultation.' }, 400);
        }
        const updatedVote = {
          ...targetVote,
          votedApartments: [...(targetVote.votedApartments || []), body.apartmentId],
          options: (targetVote.options || []).map((o) =>
            o.id === body.optionId ? { ...o, votes: o.votes + 1 } : o
          ),
        };
        const nextVotes = (state.votes || []).map((v) => (v.id === voteId ? updatedVote : v));
        await saveBuildingState(sql, buildingId, { ...state, votes: nextVotes });
        await writeAuditLog(sql, buildingId, actor, 'CAST_VOTE', 'vote', voteId, `Vote enregistré pour ${body.apartmentId} (${targetVote.title})`);
        return jsonResponse({ ok: true, vote: updatedVote });
      }

      const voteResidentCastMatch = urlPath.match(/^\/api\/votes\/([^/]+)\/resident-cast$/);
      if (voteResidentCastMatch && method === 'POST') {
        if (!checkResidentChatRateLimit(request)) {
          return jsonResponse({ error: 'Trop de tentatives récentes. Réessayez dans quelques minutes.' }, 429);
        }
        const voteId = decodeURIComponent(voteResidentCastMatch[1]);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const apt = (state.apartments || []).find((a) => a.id === body.apartmentId);
        if (!apt || apt.occupancy === 'vacant') {
          return jsonResponse({ error: 'Logement non éligible au vote.' }, 400);
        }
        if (String(body.pin || '').trim() !== String(apt.residentPin || '').trim()) {
          return jsonResponse(
            { error: 'Code PIN du logement incorrect. Demandez votre code à 4 chiffres au Président du Syndic.' },
            401
          );
        }
        const targetVote = (state.votes || []).find((v) => v.id === voteId);
        if (!targetVote || targetVote.status !== 'active') {
          return jsonResponse({ error: 'Cette consultation est clôturée ou introuvable.' }, 400);
        }
        if ((targetVote.votedApartments || []).includes(apt.id)) {
          return jsonResponse({ error: 'Ce logement a déjà voté pour cette consultation.' }, 400);
        }
        const updatedVote = {
          ...targetVote,
          votedApartments: [...(targetVote.votedApartments || []), apt.id],
          options: (targetVote.options || []).map((o) =>
            o.id === body.optionId ? { ...o, votes: o.votes + 1 } : o
          ),
        };
        const nextVotes = (state.votes || []).map((v) => (v.id === voteId ? updatedVote : v));
        await saveBuildingState(sql, buildingId, { ...state, votes: nextVotes });
        await writeAuditLog(
          sql,
          buildingId,
          { fullName: `${apt.number} (${apt.resident.name})`, role: 'resident' },
          'RESIDENT_CAST_VOTE',
          'vote',
          voteId,
          `Vote en ligne enregistré par ${apt.number} (${targetVote.title})`
        );
        return jsonResponse({ ok: true, vote: updatedVote });
      }

      if (urlPath === '/api/minutes' && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.minutes?.id) return jsonResponse({ error: 'PV invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          assemblyMinutes: [body.minutes, ...(state.assemblyMinutes || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'ADD_MINUTES', 'minutes', body.minutes.id, `PV d'AG enregistré : ${body.minutes.title}`);
        return jsonResponse({ ok: true, minutes: body.minutes }, 201);
      }

      const minutesItemMatch = urlPath.match(/^\/api\/minutes\/([^/]+)$/);
      if (minutesItemMatch && method === 'PUT') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const pvId = decodeURIComponent(minutesItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.minutes;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !patch) return jsonResponse({ error: 'PV invalide.' }, 400);
        let updatedPv = null;
        const nextList = (state.assemblyMinutes || []).map((m) => {
          if (m.id !== pvId) return m;
          updatedPv = { ...m, ...patch, id: pvId };
          return updatedPv;
        });
        if (!updatedPv) return jsonResponse({ error: 'PV introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, assemblyMinutes: nextList });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_MINUTES', 'minutes', pvId, `PV d'AG modifié : ${updatedPv.title}`);
        return jsonResponse({ ok: true, minutes: updatedPv });
      }

      if (minutesItemMatch && method === 'DELETE') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const pvId = decodeURIComponent(minutesItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const target = (state.assemblyMinutes || []).find((m) => m.id === pvId);
        if (!target) return jsonResponse({ ok: false, error: 'PV introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          assemblyMinutes: (state.assemblyMinutes || []).filter((m) => m.id !== pvId),
        });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_MINUTES', 'minutes', pvId, `PV d'AG supprimé : ${target.title}`);
        return jsonResponse({ ok: true });
      }

      if (urlPath === '/api/rules' && method === 'PUT') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const rules = body.houseRules || [];
        await saveBuildingState(sql, buildingId, { ...state, houseRules: rules });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_RULES', 'rules', buildingId, 'Règlement intérieur mis à jour');
        return jsonResponse({ ok: true, houseRules: rules });
      }

      if (urlPath === '/api/vendors' && method === 'POST') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state || !body?.vendor?.id) return jsonResponse({ error: 'Prestataire invalide.' }, 400);
        await saveBuildingState(sql, buildingId, {
          ...state,
          vendors: [...(state.vendors || []), body.vendor],
        });
        await writeAuditLog(sql, buildingId, actor, 'ADD_VENDOR', 'vendor', body.vendor.id, `Prestataire ajouté : ${body.vendor.name}`);
        return jsonResponse({ ok: true, vendor: body.vendor }, 201);
      }

      const vendorItemMatch = urlPath.match(/^\/api\/vendors\/([^/]+)$/);
      if (vendorItemMatch && method === 'PUT') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const venId = decodeURIComponent(vendorItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.vendor;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !patch) return jsonResponse({ error: 'Prestataire invalide.' }, 400);
        let updatedVen = null;
        const nextVendors = (state.vendors || []).map((v) => {
          if (v.id !== venId) return v;
          updatedVen = { ...v, ...patch, id: venId };
          return updatedVen;
        });
        if (!updatedVen) return jsonResponse({ error: 'Prestataire introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, vendors: nextVendors });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_VENDOR', 'vendor', venId, `Prestataire modifié : ${updatedVen.name}`);
        return jsonResponse({ ok: true, vendor: updatedVen });
      }

      if (vendorItemMatch && method === 'DELETE') {
        if (!canGovernance(actor.role)) return jsonResponse({ error: 'Accès refusé.' }, 403);
        const venId = decodeURIComponent(vendorItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const target = (state.vendors || []).find((v) => v.id === venId);
        if (!target) return jsonResponse({ ok: false, error: 'Prestataire introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, {
          ...state,
          vendors: (state.vendors || []).filter((v) => v.id !== venId),
        });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_VENDOR', 'vendor', venId, `Prestataire supprimé : ${target.name}`);
        return jsonResponse({ ok: true });
      }

      // Pack 3: Payment Declarations (BaridiMob / CCP proof submitted by resident)
      if (urlPath === '/api/payment-declarations' && method === 'POST') {
        if (!checkResidentReportRateLimit(request)) {
          return jsonResponse({ error: 'Trop d’envois récents. Veuillez patienter quelques minutes.' }, 429);
        }
        const body = await readJsonBody(request);
        const raw = body?.declaration || body || {};
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const apt = (state.apartments || []).find((a) => a.id === raw.apartmentId);
        const amountNum = Number(raw.amountDZD);
        if (!apt || !Number.isFinite(amountNum) || amountNum <= 0) {
          return jsonResponse({ error: 'Logement ou montant invalide.' }, 400);
        }
        const proofDataUrl = validateSafePhotoDataUrl(raw.proofDataUrl);
        const specialCall = raw.specialCallId
          ? (state.specialCalls || []).find((sc) => sc.id === raw.specialCallId)
          : null;
        const decl = {
          id: `decl-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          apartmentId: apt.id,
          apartmentNumber: apt.number,
          residentName: apt.resident.name,
          month: String(raw.month || new Date().getFullYear()).trim().slice(0, 10),
          ...(specialCall ? { specialCallId: specialCall.id, specialCallTitle: specialCall.title } : {}),
          amountDZD: amountNum,
          paymentMethod: raw.paymentMethod || 'BaridiMob',
          reference: String(raw.reference || '').trim().slice(0, 80) || undefined,
          ...(proofDataUrl ? { proofDataUrl } : {}),
          notes: String(raw.notes || '').trim().slice(0, 300) || undefined,
          status: 'pending',
          submittedAt: new Date().toISOString(),
        };
        await saveBuildingState(sql, buildingId, {
          ...state,
          paymentDeclarations: [decl, ...(state.paymentDeclarations || [])],
        });
        await writeAuditLog(
          sql,
          buildingId,
          { fullName: `${apt.number} (${apt.resident.name})`, role: 'resident' },
          'DECLARE_PAYMENT',
          'payment_declaration',
          decl.id,
          `Déclaration ${decl.paymentMethod} — ${apt.number} (${specialCall ? specialCall.title : decl.month})`,
          decl.amountDZD
        );
        return jsonResponse({ ok: true, declaration: { ...decl, proofDataUrl: undefined } }, 201);
      }

      const declApproveMatch = urlPath.match(/^\/api\/payment-declarations\/([^/]+)\/approve$/);
      if (declApproveMatch && method === 'POST') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const declId = decodeURIComponent(declApproveMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const decl = (state.paymentDeclarations || []).find((d) => d.id === declId);
        if (!decl) return jsonResponse({ error: 'Déclaration introuvable.' }, 404);

        const nowIso = new Date().toISOString();
        const remainingDecls = (state.paymentDeclarations || []).filter((d) => d.id !== declId);

        if (decl.specialCallId) {
          let createdContrib = null;
          let targetCall = null;
          const nextCalls = (state.specialCalls || []).map((sc) => {
            if (sc.id !== decl.specialCallId) return sc;
            targetCall = sc;
            const seq = String((sc.contributions || []).length + 1).padStart(3, '0');
            createdContrib = {
              id: `spc-${Date.now()}`,
              receiptNumber: `APP-${sc.id.slice(-4).toUpperCase()}-${seq}`,
              apartmentId: decl.apartmentId,
              apartmentNumber: decl.apartmentNumber,
              residentName: decl.residentName || decl.apartmentNumber,
              amountDZD: Number(decl.amountDZD),
              paymentDate: nowIso,
              paymentMethod: decl.paymentMethod,
              collectedBy: actor.fullName,
              notes: decl.reference ? `Réf: ${decl.reference}` : decl.notes,
            };
            return { ...sc, contributions: [createdContrib, ...(sc.contributions || [])] };
          });
          if (!createdContrib || !targetCall) {
            return jsonResponse({ error: 'Appel de fonds introuvable.' }, 404);
          }
          const tx = {
            id: `tx-spcall-${createdContrib.id}`,
            date: nowIso.slice(0, 10),
            type: 'recette',
            fund: targetCall.fund || 'reserve',
            category:
              targetCall.fund === 'reserve' ? 'Dotation Fonds de Réserve' : 'Cotisations Copropriétaires',
            amountDZD: createdContrib.amountDZD,
            description: `Appel spécial "${targetCall.title}" — ${decl.apartmentNumber} (${createdContrib.residentName})`,
            referenceDoc: createdContrib.receiptNumber,
            paymentMethod: decl.paymentMethod,
          };
          await saveBuildingState(sql, buildingId, {
            ...state,
            paymentDeclarations: remainingDecls,
            specialCalls: nextCalls,
            transactions: [tx, ...(state.transactions || [])],
          });
          await writeAuditLog(
            sql,
            buildingId,
            actor,
            'APPROVE_PAYMENT_DECLARATION',
            'special_call',
            createdContrib.id,
            `Validation virement ${decl.apartmentNumber} — ${targetCall.title}`,
            createdContrib.amountDZD
          );
          return jsonResponse({
            ok: true,
            specialCalls: nextCalls,
            transaction: tx,
            paymentDeclarations: remainingDecls,
          });
        }

        const prefix = `REC-${decl.month}-`;
        const maxSeq = (state.payments || []).reduce((max, p) => {
          if (String(p.receiptNumber || '').startsWith(prefix)) {
            const n = parseInt(String(p.receiptNumber).slice(prefix.length), 10);
            if (!isNaN(n) && n > max) return n;
          }
          return max;
        }, 0);
        const receiptNumber = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
        const payment = {
          id: `pay-${decl.month}-${Date.now()}`,
          receiptNumber,
          apartmentId: decl.apartmentId,
          apartmentNumber: decl.apartmentNumber,
          residentName: decl.residentName || decl.apartmentNumber,
          month: decl.month,
          amountDZD: Number(decl.amountDZD),
          paymentDate: nowIso,
          paymentMethod: decl.paymentMethod,
          collectedBy: actor.fullName,
          notes: [decl.reference ? `Réf: ${decl.reference}` : '', decl.notes || ''].filter(Boolean).join(' · ') || 'Virement validé en ligne',
        };
        const tx = {
          id: `tx-rec-${payment.id}`,
          date: nowIso.slice(0, 10),
          type: 'recette',
          fund: 'courant',
          category: 'Cotisations Copropriétaires',
          amountDZD: payment.amountDZD,
          description: `Cotisation ${payment.month} - ${payment.apartmentNumber} (${payment.residentName})`,
          referenceDoc: payment.receiptNumber,
          paymentMethod: payment.paymentMethod,
          ...(decl.proofDataUrl ? { attachmentDataUrl: decl.proofDataUrl, attachmentName: `Preuve_${payment.apartmentNumber}.jpg` } : {}),
        };
        await saveBuildingState(sql, buildingId, {
          ...state,
          paymentDeclarations: remainingDecls,
          payments: [payment, ...(state.payments || [])],
          transactions: [tx, ...(state.transactions || [])],
        });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'APPROVE_PAYMENT_DECLARATION',
          'payment',
          payment.id,
          `Validation paiement déclaré ${payment.receiptNumber} — ${payment.apartmentNumber}`,
          payment.amountDZD
        );
        return jsonResponse({
          ok: true,
          payment,
          transaction: tx,
          paymentDeclarations: remainingDecls,
        });
      }

      const declItemMatch = urlPath.match(/^\/api\/payment-declarations\/([^/]+)$/);
      if (declItemMatch && method === 'DELETE') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const declId = decodeURIComponent(declItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const remaining = (state.paymentDeclarations || []).filter((d) => d.id !== declId);
        await saveBuildingState(sql, buildingId, { ...state, paymentDeclarations: remaining });
        await writeAuditLog(sql, buildingId, actor, 'REJECT_PAYMENT_DECLARATION', 'payment_declaration', declId, 'Déclaration de paiement rejetée/supprimée');
        return jsonResponse({ ok: true, paymentDeclarations: remaining });
      }

      // Pack 3: Special Calls (Appels de fonds exceptionnels / Projets AG)
      if (urlPath === '/api/special-calls' && method === 'POST') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const body = await readJsonBody(request);
        const sc = body?.specialCall;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !sc?.id || !sc?.title) return jsonResponse({ error: 'Appel de fonds invalide.' }, 400);
        const cleanCall = {
          ...sc,
          amountPerApartmentDZD: Number(sc.amountPerApartmentDZD) || 0,
          contributions: Array.isArray(sc.contributions) ? sc.contributions : [],
        };
        const nextCalls = [cleanCall, ...(state.specialCalls || [])];
        await saveBuildingState(sql, buildingId, { ...state, specialCalls: nextCalls });
        await writeAuditLog(sql, buildingId, actor, 'CREATE_SPECIAL_CALL', 'special_call', cleanCall.id, `Appel de fonds créé : ${cleanCall.title}`, cleanCall.amountPerApartmentDZD);
        return jsonResponse({ ok: true, specialCall: cleanCall }, 201);
      }

      const scContribMatch = urlPath.match(/^\/api\/special-calls\/([^/]+)\/contribute$/);
      if (scContribMatch && method === 'POST') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const callId = decodeURIComponent(scContribMatch[1]);
        const body = await readJsonBody(request);
        const contrib = body?.contribution;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !contrib?.id) return jsonResponse({ error: 'Contribution invalide.' }, 400);
        let targetCall = null;
        const nextCalls = (state.specialCalls || []).map((sc) => {
          if (sc.id !== callId) return sc;
          targetCall = sc;
          return { ...sc, contributions: [contrib, ...(sc.contributions || [])] };
        });
        if (!targetCall) return jsonResponse({ error: 'Appel de fonds introuvable.' }, 404);
        const tx = {
          id: `tx-spcall-${contrib.id}`,
          date: String(contrib.paymentDate || new Date().toISOString()).slice(0, 10),
          type: 'recette',
          fund: targetCall.fund || 'reserve',
          category: targetCall.fund === 'reserve' ? 'Dotation Fonds de Réserve' : 'Cotisations Copropriétaires',
          amountDZD: Number(contrib.amountDZD),
          description: `Appel spécial "${targetCall.title}" — ${contrib.apartmentNumber} (${contrib.residentName})`,
          referenceDoc: contrib.receiptNumber,
          paymentMethod: contrib.paymentMethod,
        };
        await saveBuildingState(sql, buildingId, {
          ...state,
          specialCalls: nextCalls,
          transactions: [tx, ...(state.transactions || [])],
        });
        await writeAuditLog(sql, buildingId, actor, 'RECORD_SPECIAL_CONTRIB', 'special_call', contrib.id, `Encaissement appel "${targetCall.title}" — ${contrib.apartmentNumber}`, Number(contrib.amountDZD));
        return jsonResponse({ ok: true, specialCalls: nextCalls, transaction: tx }, 201);
      }

      const scContribDelMatch = urlPath.match(/^\/api\/special-calls\/([^/]+)\/contributions\/([^/]+)$/);
      if (scContribDelMatch && method === 'DELETE') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const callId = decodeURIComponent(scContribDelMatch[1]);
        const contribId = decodeURIComponent(scContribDelMatch[2]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const nextCalls = (state.specialCalls || []).map((sc) =>
          sc.id === callId
            ? { ...sc, contributions: (sc.contributions || []).filter((c) => c.id !== contribId) }
            : sc
        );
        const nextTxs = (state.transactions || []).filter((t) => t.id !== `tx-spcall-${contribId}`);
        await saveBuildingState(sql, buildingId, { ...state, specialCalls: nextCalls, transactions: nextTxs });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_SPECIAL_CONTRIB', 'special_call', contribId, 'Contribution appel spécial supprimée');
        return jsonResponse({ ok: true, specialCalls: nextCalls });
      }

      const scItemMatch = urlPath.match(/^\/api\/special-calls\/([^/]+)$/);
      if (scItemMatch && method === 'PUT') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const callId = decodeURIComponent(scItemMatch[1]);
        const body = await readJsonBody(request);
        const patch = body?.specialCall;
        const state = await getBuildingState(sql, buildingId);
        if (!state || !patch) return jsonResponse({ error: 'Appel invalide.' }, 400);
        let updatedCall = null;
        const nextCalls = (state.specialCalls || []).map((sc) => {
          if (sc.id !== callId) return sc;
          updatedCall = { ...sc, ...patch, id: callId, contributions: sc.contributions || [] };
          return updatedCall;
        });
        if (!updatedCall) return jsonResponse({ error: 'Appel introuvable.' }, 404);
        await saveBuildingState(sql, buildingId, { ...state, specialCalls: nextCalls });
        await writeAuditLog(sql, buildingId, actor, 'UPDATE_SPECIAL_CALL', 'special_call', callId, `Appel modifié : ${updatedCall.title}`);
        return jsonResponse({ ok: true, specialCall: updatedCall });
      }

      if (scItemMatch && method === 'DELETE') {
        if (!canFinance(actor.role)) return jsonResponse({ error: 'Réservé au Président ou Trésorier.' }, 403);
        const callId = decodeURIComponent(scItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false }, 404);
        const target = (state.specialCalls || []).find((sc) => sc.id === callId);
        if (!target) return jsonResponse({ ok: false }, 404);
        const contribIds = new Set((target.contributions || []).map((c) => `tx-spcall-${c.id}`));
        await saveBuildingState(sql, buildingId, {
          ...state,
          specialCalls: (state.specialCalls || []).filter((sc) => sc.id !== callId),
          transactions: (state.transactions || []).filter((t) => !contribIds.has(t.id)),
        });
        await writeAuditLog(sql, buildingId, actor, 'DELETE_SPECIAL_CALL', 'special_call', callId, `Appel spécial supprimé : ${target.title}`);
        return jsonResponse({ ok: true });
      }

      // Badge / Chip Requests ("Demande de puce")
      if (urlPath === '/api/badge-requests' && method === 'POST') {
        if (!checkResidentReportRateLimit(request)) {
          return jsonResponse({ error: 'Trop de demandes récentes. Veuillez patienter quelques minutes.' }, 429);
        }
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const apt = (state.apartments || []).find((a) => a.id === body?.apartmentId);
        if (!apt) return jsonResponse({ error: 'Logement introuvable.' }, 404);
        if (!isBureauRoleServer(actor.role)) {
          if (String(body?.pin || '').trim() !== String(apt.residentPin || '').trim()) {
            return jsonResponse({ error: 'Code PIN incorrect pour soumettre une demande de puce.' }, 401);
          }
        }
        const qty = Math.max(1, Math.min(5, Math.floor(Number(body?.quantity) || 1)));
        const allowedReasons = ['nouvelle', 'supplementaire', 'perdue', 'defectueuse'];
        const allowedTypes = ['entree_ascenseur', 'entree', 'ascenseur'];
        const reason = allowedReasons.includes(body?.reason) ? body.reason : 'nouvelle';
        const badgeType = allowedTypes.includes(body?.badgeType) ? body.badgeType : 'entree_ascenseur';
        const year = new Date().getFullYear();
        const prefix = `PUC-${year}-`;
        const maxSeq = (state.badgeRequests || []).reduce((max, r) => {
          if (String(r.requestNumber || '').startsWith(prefix)) {
            const n = parseInt(String(r.requestNumber).slice(prefix.length), 10);
            if (!isNaN(n) && n > max) return n;
          }
          return max;
        }, 0);
        const requestNumber = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
        const newReq = {
          id: `puc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          requestNumber,
          apartmentId: apt.id,
          apartmentNumber: apt.number,
          residentName: apt.resident.name,
          phone: String(body?.phone || apt.resident.phone || '').trim().slice(0, 40) || undefined,
          badgeType,
          reason,
          quantity: qty,
          notes: String(body?.notes || '').trim().slice(0, 400) || undefined,
          status: 'pending',
          submittedAt: new Date().toISOString(),
        };
        const nextReqs = [newReq, ...(state.badgeRequests || [])];
        await saveBuildingState(sql, buildingId, { ...state, badgeRequests: nextReqs });
        await writeAuditLog(
          sql,
          buildingId,
          isBureauRoleServer(actor.role) ? actor : { fullName: `${apt.number} (${apt.resident.name})`, role: 'resident' },
          'CREATE_BADGE_REQUEST',
          'badge_request',
          newReq.id,
          `Demande de puce ${requestNumber} — ${apt.number} (x${qty}, ${reason})`
        );
        return jsonResponse({ ok: true, badgeRequest: newReq }, 201);
      }

      const badgeStatusMatch = urlPath.match(/^\/api\/badge-requests\/([^/]+)\/status$/);
      if (badgeStatusMatch && method === 'POST') {
        if (!isBureauRoleServer(actor.role)) {
          return jsonResponse({ error: 'Action réservée au Bureau Syndic.' }, 403);
        }
        const reqId = decodeURIComponent(badgeStatusMatch[1]);
        const body = await readJsonBody(request);
        const allowedStatuses = ['pending', 'approved', 'ready', 'delivered', 'rejected'];
        if (!allowedStatuses.includes(body?.status)) {
          return jsonResponse({ error: 'Statut invalide.' }, 400);
        }
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const target = (state.badgeRequests || []).find((r) => r.id === reqId);
        if (!target) return jsonResponse({ error: 'Demande introuvable.' }, 404);
        const nowIso = new Date().toISOString();
        const prevStatus = target.status;
        const nextStatus = body.status;
        const updatedReq = {
          ...target,
          status: nextStatus,
          adminNotes: body?.adminNotes !== undefined ? String(body.adminNotes).trim().slice(0, 400) || undefined : target.adminNotes,
          assignedCode: body?.assignedCode !== undefined ? String(body.assignedCode).trim().slice(0, 60) || undefined : target.assignedCode,
          updatedAt: nowIso,
          handledBy: actor.fullName,
          deliveredAt: nextStatus === 'delivered' ? target.deliveredAt || nowIso : target.deliveredAt,
        };
        const nextReqs = (state.badgeRequests || []).map((r) => (r.id === reqId ? updatedReq : r));
        // Auto-increment apartment badgesCount when newly marked delivered (not for replacements of lost/defective if? Actually track physical chips held: increment for nouvelle/supplementaire, keep or allow manual adjust)
        let nextApartments = state.apartments || [];
        if (nextStatus === 'delivered' && prevStatus !== 'delivered' && target.reason !== 'perdue' && target.reason !== 'defectueuse') {
          nextApartments = nextApartments.map((a) =>
            a.id === target.apartmentId
              ? {
                  ...a,
                  resident: {
                    ...a.resident,
                    badgesCount: (a.resident?.badgesCount ?? 2) + (Number(target.quantity) || 1),
                  },
                }
              : a
          );
        }
        await saveBuildingState(sql, buildingId, { ...state, badgeRequests: nextReqs, apartments: nextApartments });
        await writeAuditLog(
          sql,
          buildingId,
          actor,
          'UPDATE_BADGE_REQUEST',
          'badge_request',
          reqId,
          `Demande puce ${target.requestNumber} (${target.apartmentNumber}) → ${nextStatus}`
        );
        return jsonResponse({ ok: true, badgeRequest: updatedReq, badgeRequests: nextReqs, apartments: nextApartments });
      }

      const badgeItemMatch = urlPath.match(/^\/api\/badge-requests\/([^/]+)$/);
      if (badgeItemMatch && method === 'DELETE') {
        const reqId = decodeURIComponent(badgeItemMatch[1]);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ ok: false, error: 'Bâtiment introuvable.' }, 404);
        const target = (state.badgeRequests || []).find((r) => r.id === reqId);
        if (!target) return jsonResponse({ ok: false, error: 'Demande introuvable.' }, 404);
        if (!isBureauRoleServer(actor.role)) {
          const aptIdParam = reqUrl.searchParams.get('apartmentId') || '';
          const pinParam = reqUrl.searchParams.get('pin') || '';
          const apt = (state.apartments || []).find((a) => a.id === target.apartmentId);
          if (
            target.status !== 'pending' ||
            !apt ||
            apt.id !== aptIdParam ||
            String(pinParam).trim() !== String(apt.residentPin || '').trim()
          ) {
            return jsonResponse({ error: 'Annulation impossible (autorisation ou statut invalide).' }, 403);
          }
        }
        const remaining = (state.badgeRequests || []).filter((r) => r.id !== reqId);
        await saveBuildingState(sql, buildingId, { ...state, badgeRequests: remaining });
        await writeAuditLog(
          sql,
          buildingId,
          isBureauRoleServer(actor.role) ? actor : { fullName: target.apartmentNumber, role: 'resident' },
          'DELETE_BADGE_REQUEST',
          'badge_request',
          reqId,
          `Suppression demande de puce ${target.requestNumber} (${target.apartmentNumber})`
        );
        return jsonResponse({ ok: true, badgeRequests: remaining });
      }

      // Pack 4: Resident Private Space ("Mon Logement" via 4-digit PIN)
      if (urlPath === '/api/resident/my-apartment' && method === 'POST') {
        if (!checkResidentChatRateLimit(request)) {
          return jsonResponse({ error: 'Trop de tentatives récentes. Veuillez patienter quelques minutes.' }, 429);
        }
        const body = await readJsonBody(request);
        const state = await getBuildingState(sql, buildingId);
        if (!state) return jsonResponse({ error: 'Bâtiment introuvable.' }, 404);
        const apt = (state.apartments || []).find((a) => a.id === body.apartmentId);
        if (!apt) return jsonResponse({ error: 'Logement introuvable.' }, 404);
        if (String(body.pin || '').trim() !== String(apt.residentPin || '').trim()) {
          return jsonResponse(
            { error: 'Code PIN incorrect. Demandez votre code personnel à 4 chiffres au Président du Syndic.' },
            401
          );
        }
        const myPayments = (state.payments || []).filter((p) => p.apartmentId === apt.id);
        const mySpecialCalls = (state.specialCalls || []).map((sc) => {
          const myContribs = (sc.contributions || []).filter((c) => c.apartmentId === apt.id);
          return {
            id: sc.id,
            title: sc.title,
            amountPerApartmentDZD: sc.amountPerApartmentDZD,
            dueDate: sc.dueDate,
            paidDZD: myContribs.reduce((s, c) => s + c.amountDZD, 0),
            contributions: myContribs,
          };
        });
        const myPendingDecls = (state.paymentDeclarations || [])
          .filter((d) => d.apartmentId === apt.id)
          .map(({ proofDataUrl: _p, ...rest }) => rest);
        const myBadgeRequests = (state.badgeRequests || []).filter((r) => r.apartmentId === apt.id);
        return jsonResponse({
          ok: true,
          apartment: {
            id: apt.id,
            number: apt.number,
            floor: apt.floor,
            occupancy: apt.occupancy,
            residentName: apt.resident.name,
            badgesCount: apt.resident?.badgesCount ?? 2,
          },
          payments: myPayments,
          specialCalls: mySpecialCalls,
          pendingDeclarations: myPendingDecls,
          badgeRequests: myBadgeRequests,
        });
      }

      if (urlPath === '/api/audit-logs' && method === 'GET') {
        if (actor.role === 'resident') return jsonResponse({ error: 'Accès réservé au Bureau Syndic.' }, 403);
        const limit = Math.max(1, Math.min(500, Number(reqUrl.searchParams.get('limit') || 150)));
        const logs = await sql`
          SELECT id, building_id AS "buildingId", timestamp, actor_name AS "actorName",
                 actor_role AS "actorRole", action, entity_type AS "entityType",
                 entity_id AS "entityId", summary, amount_dzd AS "amountDZD"
          FROM gest_audit_logs
          WHERE building_id = ${buildingId}
          ORDER BY timestamp DESC
          LIMIT ${limit}
        `;
        return jsonResponse({ logs });
      }

      return jsonResponse({ error: 'Route API introuvable.' }, 404);
    } catch (err) {
      console.error('[Gest-AADL Neon API Error]', err);
      return jsonResponse({ error: err?.message || 'Erreur serveur.' }, 400);
    }
  },
};

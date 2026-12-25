import {
  Apartment,
  AppData,
  AssemblyMinutes,
  AssemblyVote,
  AuditLogEntry,
  AuthUser,
  BadgeRequest,
  BadgeRequestReason,
  BadgeRequestScope,
  BadgeRequestStatus,
  BudgetAllocation,
  BuildingInfo,
  BuildingSummary,
  BureauRole,
  HouseRuleSection,
  Incident,
  IncidentMessage,
  IncidentStatus,
  ManagedUser,
  Notice,
  PaymentDeclaration,
  PaymentRecord,
  PreventiveTask,
  SpecialCall,
  SpecialCallContribution,
  Transaction,
  UserRole,
  Vendor,
  VendorQuote,
} from '../types';
import { normalizeAppData } from '../utils/storage';

const TOKEN_KEY = 'gest_aadl_auth_token';
const LOCAL_SESSION_KEY = 'gest_aadl_local_session_v1';
const LOCAL_PASSWORDS_KEY = 'gest_aadl_local_passwords_v1';
const LOCAL_USERS_KEY = 'gest_aadl_local_users_v1';
const LOCAL_AUDIT_KEY = 'gest_aadl_local_audit_v1';

export interface ServerStatus {
  connected: boolean;
  role: UserRole;
  user: AuthUser;
  isDefaultPassword: boolean;
}

const DEFAULT_LOCAL_PASSWORDS: Record<string, string> = {
  president: 'syndic2026',
  tresorier: 'tresorier2026',
  technique: 'tech2026',
};

const DEFAULT_LOCAL_USERS: ManagedUser[] = [
  {
    id: 'usr-president',
    username: 'president',
    fullName: 'Président du Comité',
    role: 'president',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'usr-tresorier',
    username: 'tresorier',
    fullName: 'Trésorier du Comité',
    role: 'treasurer',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'usr-technique',
    username: 'technique',
    fullName: 'Responsable Technique',
    role: 'technical',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

function getLocalUsers(): ManagedUser[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as ManagedUser[];
    }
  } catch {
    // ignore
  }
  return DEFAULT_LOCAL_USERS;
}

function saveLocalUsers(users: ManagedUser[]): void {
  try {
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch {
    // ignore
  }
}

function getLocalPasswords(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_PASSWORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed as Record<string, string>;
    }
  } catch {
    // ignore
  }
  return {};
}

function saveLocalPasswords(passwords: Record<string, string>): void {
  try {
    localStorage.setItem(LOCAL_PASSWORDS_KEY, JSON.stringify(passwords));
  } catch {
    // ignore
  }
}

function getLocalPasswordForUser(username: string): string | undefined {
  const overrides = getLocalPasswords();
  return overrides[username] ?? DEFAULT_LOCAL_PASSWORDS[username];
}

function getLocalSessionName(): string {
  try {
    return localStorage.getItem(LOCAL_SESSION_KEY) || 'president';
  } catch {
    return 'president';
  }
}

function getLocalServerStatus(): ServerStatus {
  const sessionName = getLocalSessionName();
  if (sessionName === 'resident') {
    return {
      connected: false,
      role: 'resident',
      user: { id: 'resident', username: 'resident', fullName: 'Résident', role: 'resident' },
      isDefaultPassword: false,
    };
  }
  const users = getLocalUsers();
  const acct = users.find((u) => u.username === sessionName) || users[0] || DEFAULT_LOCAL_USERS[0];
  const overrides = getLocalPasswords();
  const usesDefaultPwd =
    Boolean(DEFAULT_LOCAL_PASSWORDS[acct.username]) && !overrides[acct.username];
  return {
    connected: false,
    role: acct.role,
    user: { id: acct.id, username: acct.username, fullName: acct.fullName, role: acct.role },
    isDefaultPassword: usesDefaultPwd,
  };
}

export function appendLocalAuditLog(
  buildingId: string,
  actor: { fullName: string; role: UserRole },
  action: string,
  entityType: string,
  summary: string,
  amountDZD?: number
): void {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_KEY);
    const existing: AuditLogEntry[] = raw ? JSON.parse(raw) : [];
    const entry: AuditLogEntry = {
      id: `aud-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      buildingId,
      timestamp: new Date().toISOString(),
      actorName: actor.fullName || 'Syndic',
      actorRole: actor.role,
      action,
      entityType,
      summary,
      ...(amountDZD !== undefined ? { amountDZD } : {}),
    };
    const next = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 250);
    localStorage.setItem(LOCAL_AUDIT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function getLocalAuditLogs(buildingId: string, limit = 150): AuditLogEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_AUDIT_KEY);
    const parsed: AuditLogEntry[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e.buildingId === buildingId).slice(0, limit);
  } catch {
    return [];
  }
}

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; data?: T; error?: string; offline?: boolean }> {
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        ...getAuthHeaders(),
        ...(options.headers || {}),
      },
      credentials: 'include',
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, offline: true, error: 'Serveur hors ligne' };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: body.error || `Erreur serveur (${res.status})` };
    }
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, offline: true, error: 'Serveur hors ligne' };
  }
}

export async function fetchServerStatus(): Promise<ServerStatus> {
  try {
    const res = await fetch('/api/auth/status', {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return getLocalServerStatus();
    }
    const body = await res.json();
    const role: UserRole =
      body.role === 'president' || body.role === 'treasurer' || body.role === 'technical'
        ? body.role
        : 'resident';
    return {
      connected: true,
      role,
      user: body.user || { id: role, username: role, fullName: role, role },
      isDefaultPassword: Boolean(body.isDefaultPassword),
    };
  } catch {
    return getLocalServerStatus();
  }
}

export async function fetchBuildingsRemote(): Promise<BuildingSummary[] | null> {
  const res = await apiRequest<{ buildings: BuildingSummary[] }>('/api/buildings');
  return res.ok && res.data ? res.data.buildings : null;
}

export async function createBuildingRemote(data: AppData) {
  return apiRequest<{ ok: boolean; id: string; buildings: BuildingSummary[] }>('/api/buildings', {
    method: 'POST',
    body: JSON.stringify({ data }),
  });
}

export async function fetchRemoteState(buildingId?: string): Promise<{
  data: AppData;
  buildingId: string;
  buildings: BuildingSummary[];
} | null> {
  const qs = buildingId ? `?buildingId=${encodeURIComponent(buildingId)}` : '';
  const res = await apiRequest<{ data: Partial<AppData> | null; buildingId: string; buildings: BuildingSummary[] }>(
    `/api/state${qs}`
  );
  if (!res.ok || !res.data?.data) return null;
  return {
    data: normalizeAppData(res.data.data),
    buildingId: res.data.buildingId,
    buildings: res.data.buildings || [],
  };
}

export async function seedRemoteStateIfEmpty(data: AppData): Promise<boolean> {
  const res = await apiRequest('/api/state/init', {
    method: 'POST',
    body: JSON.stringify({ data }),
  });
  return res.ok;
}

export async function replaceRemoteState(buildingId: string, data: AppData) {
  return apiRequest(`/api/state?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ buildingId, data }),
  });
}

// Granular domain API calls
export const updateBuildingRemote = (buildingId: string, building: BuildingInfo) =>
  apiRequest<{ building?: BuildingInfo; apartments?: Apartment[] }>(
    `/api/building?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ building }),
    }
  );

export const updateApartmentRemote = (buildingId: string, apartment: Apartment) =>
  apiRequest<{ apartment?: Apartment; building?: BuildingInfo; apartments?: Apartment[] }>(
    `/api/apartments/${encodeURIComponent(apartment.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ apartment }),
    }
  );

export const recordPaymentRemote = (buildingId: string, payment: PaymentRecord) =>
  apiRequest(`/api/payments?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ payment }),
  });

export const updatePaymentRemote = (buildingId: string, payment: PaymentRecord) =>
  apiRequest(`/api/payments/${encodeURIComponent(payment.id)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ payment }),
  });

export const deletePaymentRemote = (buildingId: string, paymentId: string) =>
  apiRequest(`/api/payments/${encodeURIComponent(paymentId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const addTransactionRemote = (buildingId: string, transaction: Transaction) =>
  apiRequest(`/api/transactions?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ transaction }),
  });

export const updateTransactionRemote = (buildingId: string, transaction: Transaction) =>
  apiRequest(`/api/transactions/${encodeURIComponent(transaction.id)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ transaction }),
  });

export const deleteTransactionRemote = (buildingId: string, txId: string) =>
  apiRequest(`/api/transactions/${encodeURIComponent(txId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const updateBudgetRemote = (buildingId: string, budgetPlan: BudgetAllocation[]) =>
  apiRequest(`/api/budget?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ budgetPlan }),
  });

export const uploadAttachmentRemote = (filename: string, dataUrl: string) =>
  apiRequest<{ ok: boolean; url: string; name: string }>('/api/uploads', {
    method: 'POST',
    body: JSON.stringify({ filename, dataUrl }),
  });

export interface ResidentIncidentReportPayload {
  title: string;
  category: Incident['category'];
  location: string;
  floor: number;
  priority: Incident['priority'];
  description: string;
  reportedBy: string;
  apartmentId?: string;
  apartmentNumber?: string;
  pin?: string;
  initialMessage?: string;
  photoUrl?: string;
}

export const unlockIncidentChatRemote = (
  buildingId: string,
  incidentId: string,
  payload: { trackingCode?: string; apartmentId?: string; pin?: string }
) =>
  apiRequest<{ ok: boolean; chatToken: string; incident: Incident }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/unlock-chat?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

export const fetchIncidentMessagesRemote = (
  buildingId: string,
  incidentId: string,
  chatToken?: string
) =>
  apiRequest<{
    ok: boolean;
    locked?: boolean;
    messages: IncidentMessage[];
    description?: string;
    photoUrl?: string;
    reportedBy?: string;
    status: IncidentStatus;
    assignedVendor?: string;
    resolutionNotes?: string;
  }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/messages?buildingId=${encodeURIComponent(buildingId)}`,
    chatToken ? { headers: { 'X-Incident-Chat-Token': chatToken } } : {}
  );

export const sendIncidentMessageRemote = (
  buildingId: string,
  incidentId: string,
  payload: { text: string; senderName?: string; apartmentNumber?: string; photoUrl?: string },
  chatToken?: string
) =>
  apiRequest<{ ok: boolean; message: IncidentMessage; incident: Incident; editToken?: string }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/messages?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      headers: chatToken ? { 'X-Incident-Chat-Token': chatToken } : undefined,
      body: JSON.stringify({ ...payload, ...(chatToken ? { chatToken } : {}) }),
    }
  );

export const updateIncidentMessageRemote = (
  buildingId: string,
  incidentId: string,
  msgId: string,
  text: string,
  editToken?: string,
  chatToken?: string
) =>
  apiRequest<{ ok: boolean; incident: Incident }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/messages/${encodeURIComponent(msgId)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      headers: chatToken ? { 'X-Incident-Chat-Token': chatToken } : undefined,
      body: JSON.stringify({ text, editToken, ...(chatToken ? { chatToken } : {}) }),
    }
  );

export const deleteIncidentMessageRemote = (
  buildingId: string,
  incidentId: string,
  msgId: string,
  editToken?: string,
  chatToken?: string
) => {
  const tokenParam = editToken ? `&editToken=${encodeURIComponent(editToken)}` : '';
  return apiRequest<{ ok: boolean; incident: Incident }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/messages/${encodeURIComponent(msgId)}?buildingId=${encodeURIComponent(buildingId)}${tokenParam}`,
    {
      method: 'DELETE',
      headers: chatToken ? { 'X-Incident-Chat-Token': chatToken } : undefined,
    }
  );
};

export const clearIncidentMessagesRemote = (buildingId: string, incidentId: string) =>
  apiRequest<{ ok: boolean; incident: Incident }>(
    `/api/incidents/${encodeURIComponent(incidentId)}/messages?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'DELETE',
    }
  );

export const reportResidentIncidentRemote = (
  buildingId: string,
  report: ResidentIncidentReportPayload
) =>
  apiRequest<{
    ok: boolean;
    incident: Incident;
    editToken?: string;
    chatToken?: string;
    trackingCode?: string;
  }>(`/api/incidents/report?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ report }),
  });

export const addIncidentRemote = (buildingId: string, incident: Incident) =>
  apiRequest(`/api/incidents?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ incident }),
  });

export const updateIncidentRemote = (buildingId: string, incident: Incident) =>
  apiRequest<{ ok: boolean; incident: Incident }>(
    `/api/incidents/${encodeURIComponent(incident.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ incident }),
    }
  );

export const deleteIncidentRemote = (buildingId: string, incidentId: string) =>
  apiRequest(`/api/incidents/${encodeURIComponent(incidentId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const updateIncidentStatusRemote = (
  buildingId: string,
  incidentId: string,
  status: IncidentStatus,
  actualCost?: number,
  resolutionNotes?: string
) =>
  apiRequest(`/api/incidents/${encodeURIComponent(incidentId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, actualCost, resolutionNotes }),
  });

export const addIncidentQuoteRemote = (buildingId: string, incidentId: string, quote: VendorQuote) =>
  apiRequest(`/api/incidents/${encodeURIComponent(incidentId)}/quotes?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ quote }),
  });

export const selectIncidentQuoteRemote = (buildingId: string, incidentId: string, quoteId: string) =>
  apiRequest(
    `/api/incidents/${encodeURIComponent(incidentId)}/quotes/${encodeURIComponent(quoteId)}/select?buildingId=${encodeURIComponent(buildingId)}`,
    { method: 'PATCH' }
  );

export const addPreventiveRemote = (buildingId: string, task: PreventiveTask) =>
  apiRequest(`/api/preventive?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ task }),
  });

export const completePreventiveRemote = (
  buildingId: string,
  taskId: string,
  performedDate: string,
  performedBy: string,
  costDZD: number,
  notes: string
) =>
  apiRequest(`/api/preventive/${encodeURIComponent(taskId)}/complete?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ performedDate, performedBy, costDZD, notes }),
  });

export const addNoticeRemote = (buildingId: string, notice: Notice) =>
  apiRequest(`/api/notices?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ notice }),
  });

export const updateNoticeRemote = (buildingId: string, notice: Notice) =>
  apiRequest<{ ok: boolean; notice: Notice }>(
    `/api/notices/${encodeURIComponent(notice.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ notice }),
    }
  );

export const deleteNoticeRemote = (buildingId: string, noticeId: string) =>
  apiRequest(`/api/notices/${encodeURIComponent(noticeId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const addVoteRemote = (buildingId: string, vote: AssemblyVote) =>
  apiRequest(`/api/votes?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ vote }),
  });

export const updateVoteRemote = (buildingId: string, vote: AssemblyVote) =>
  apiRequest<{ ok: boolean; vote: AssemblyVote }>(
    `/api/votes/${encodeURIComponent(vote.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ vote }),
    }
  );

export const deleteVoteRemote = (buildingId: string, voteId: string) =>
  apiRequest(`/api/votes/${encodeURIComponent(voteId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const toggleVoteRemote = (buildingId: string, voteId: string) =>
  apiRequest(`/api/votes/${encodeURIComponent(voteId)}/toggle?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PATCH',
  });

export const castVoteRemote = (buildingId: string, voteId: string, optionId: string, apartmentId: string) =>
  apiRequest(`/api/votes/${encodeURIComponent(voteId)}/cast?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ optionId, apartmentId }),
  });

export const residentCastVoteRemote = (
  buildingId: string,
  voteId: string,
  optionId: string,
  apartmentId: string,
  pin: string
) =>
  apiRequest<{ ok: boolean; vote: AssemblyVote }>(
    `/api/votes/${encodeURIComponent(voteId)}/resident-cast?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ optionId, apartmentId, pin }),
    }
  );

export const addMinutesRemote = (buildingId: string, minutes: AssemblyMinutes) =>
  apiRequest(`/api/minutes?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ minutes }),
  });

export const updateMinutesRemote = (buildingId: string, minutes: AssemblyMinutes) =>
  apiRequest<{ ok: boolean; minutes: AssemblyMinutes }>(
    `/api/minutes/${encodeURIComponent(minutes.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ minutes }),
    }
  );

export const deleteMinutesRemote = (buildingId: string, pvId: string) =>
  apiRequest(`/api/minutes/${encodeURIComponent(pvId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const updateHouseRulesRemote = (buildingId: string, houseRules: HouseRuleSection[]) =>
  apiRequest(`/api/rules?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'PUT',
    body: JSON.stringify({ houseRules }),
  });

export const addVendorRemote = (buildingId: string, vendor: Vendor) =>
  apiRequest(`/api/vendors?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify({ vendor }),
  });

export const updateVendorRemote = (buildingId: string, vendor: Vendor) =>
  apiRequest<{ ok: boolean; vendor: Vendor }>(
    `/api/vendors/${encodeURIComponent(vendor.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ vendor }),
    }
  );

export const deleteVendorRemote = (buildingId: string, vendorId: string) =>
  apiRequest(`/api/vendors/${encodeURIComponent(vendorId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const submitPaymentDeclarationRemote = (
  buildingId: string,
  declaration: Omit<PaymentDeclaration, 'id' | 'status' | 'submittedAt'>
) =>
  apiRequest<{ ok: boolean; declaration: PaymentDeclaration }>(
    `/api/payment-declarations?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ declaration }),
    }
  );

export const approvePaymentDeclarationRemote = (buildingId: string, declId: string) =>
  apiRequest<{
    ok: boolean;
    payment?: PaymentRecord;
    transaction?: Transaction;
    specialCalls?: SpecialCall[];
    paymentDeclarations: PaymentDeclaration[];
  }>(`/api/payment-declarations/${encodeURIComponent(declId)}/approve?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
  });

export const deletePaymentDeclarationRemote = (buildingId: string, declId: string) =>
  apiRequest<{ ok: boolean; paymentDeclarations: PaymentDeclaration[] }>(
    `/api/payment-declarations/${encodeURIComponent(declId)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'DELETE',
    }
  );

export const addSpecialCallRemote = (buildingId: string, specialCall: SpecialCall) =>
  apiRequest<{ ok: boolean; specialCall: SpecialCall }>(
    `/api/special-calls?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ specialCall }),
    }
  );

export const updateSpecialCallRemote = (buildingId: string, specialCall: SpecialCall) =>
  apiRequest<{ ok: boolean; specialCall: SpecialCall }>(
    `/api/special-calls/${encodeURIComponent(specialCall.id)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'PUT',
      body: JSON.stringify({ specialCall }),
    }
  );

export const deleteSpecialCallRemote = (buildingId: string, callId: string) =>
  apiRequest(`/api/special-calls/${encodeURIComponent(callId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });

export const recordSpecialCallContribRemote = (
  buildingId: string,
  callId: string,
  contribution: SpecialCallContribution
) =>
  apiRequest<{ ok: boolean; specialCalls: SpecialCall[]; transaction: Transaction }>(
    `/api/special-calls/${encodeURIComponent(callId)}/contribute?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ contribution }),
    }
  );

export const deleteSpecialCallContribRemote = (buildingId: string, callId: string, contribId: string) =>
  apiRequest<{ ok: boolean; specialCalls: SpecialCall[] }>(
    `/api/special-calls/${encodeURIComponent(callId)}/contributions/${encodeURIComponent(contribId)}?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'DELETE',
    }
  );

export interface MyApartmentPrivateSummary {
  apartment: {
    id: string;
    number: string;
    floor: number;
    type?: Apartment['type'];
    occupancy: Apartment['occupancy'];
    residentName: string;
    badgesCount?: number;
  };
  payments: PaymentRecord[];
  specialCalls: Array<{
    id: string;
    title: string;
    amountPerApartmentDZD: number;
    dueDate: string;
    paidDZD: number;
    contributions: SpecialCallContribution[];
  }>;
  pendingDeclarations: PaymentDeclaration[];
  badgeRequests?: BadgeRequest[];
}

export const submitBadgeRequestRemote = (
  buildingId: string,
  payload: {
    apartmentId: string;
    pin?: string;
    badgeType: BadgeRequestScope;
    reason: BadgeRequestReason;
    quantity: number;
    phone?: string;
    notes?: string;
  }
) =>
  apiRequest<{ ok: boolean; badgeRequest: BadgeRequest }>(
    `/api/badge-requests?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

export const updateBadgeRequestStatusRemote = (
  buildingId: string,
  reqId: string,
  payload: { status: BadgeRequestStatus; adminNotes?: string; assignedCode?: string }
) =>
  apiRequest<{ ok: boolean; badgeRequest: BadgeRequest; badgeRequests: BadgeRequest[]; apartments: Apartment[] }>(
    `/api/badge-requests/${encodeURIComponent(reqId)}/status?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

export const deleteBadgeRequestRemote = (
  buildingId: string,
  reqId: string,
  residentAuth?: { apartmentId: string; pin: string }
) => {
  const params = new URLSearchParams({ buildingId });
  if (residentAuth) {
    params.set('apartmentId', residentAuth.apartmentId);
    params.set('pin', residentAuth.pin);
  }
  return apiRequest<{ ok: boolean; badgeRequests: BadgeRequest[] }>(
    `/api/badge-requests/${encodeURIComponent(reqId)}?${params.toString()}`,
    {
      method: 'DELETE',
    }
  );
};

export const fetchMyApartmentByPinRemote = (buildingId: string, apartmentId: string, pin: string) =>
  apiRequest<{ ok: boolean } & MyApartmentPrivateSummary>(
    `/api/resident/my-apartment?buildingId=${encodeURIComponent(buildingId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ apartmentId, pin }),
    }
  );

export const fetchAuditLogsRemote = async (buildingId: string, limit = 150): Promise<AuditLogEntry[]> => {
  const res = await apiRequest<{ logs: AuditLogEntry[] }>(
    `/api/audit-logs?buildingId=${encodeURIComponent(buildingId)}&limit=${limit}`
  );
  if (!res.ok && res.offline) {
    return getLocalAuditLogs(buildingId, limit);
  }
  return res.ok && res.data ? res.data.logs : [];
};

// Auth & RBAC Users
export async function loginBureau(username: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const cleanUser = String(username || 'president').trim().toLowerCase();
  const res = await apiRequest<{ token?: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: cleanUser, password }),
  });
  if (!res.ok) {
    if (res.offline) {
      const acct = getLocalUsers().find((u) => u.username.toLowerCase() === cleanUser);
      const expectedPassword = acct ? getLocalPasswordForUser(acct.username) : undefined;
      if (acct && expectedPassword !== undefined && password === expectedPassword) {
        try {
          localStorage.setItem(LOCAL_SESSION_KEY, acct.username);
        } catch {
          // ignore
        }
        return { ok: true };
      }
      return { ok: false, error: 'Identifiant ou mot de passe incorrect.' };
    }
    return { ok: false, error: res.error };
  }
  try {
    localStorage.setItem(LOCAL_SESSION_KEY, cleanUser);
  } catch {
    // ignore
  }
  if (res.data?.token) localStorage.setItem(TOKEN_KEY, res.data.token);
  return { ok: true };
}

export async function logoutBureau(): Promise<void> {
  localStorage.removeItem(TOKEN_KEY);
  try {
    localStorage.setItem(LOCAL_SESSION_KEY, 'resident');
  } catch {
    // ignore
  }
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

export async function changeBureauPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await apiRequest('/api/auth/password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!res.ok && res.offline) {
    const sessionName = getLocalSessionName();
    const acct = getLocalUsers().find((u) => u.username === sessionName);
    if (!acct) {
      return { ok: false, error: 'Accès réservé aux membres du Bureau.' };
    }
    const expected = getLocalPasswordForUser(acct.username);
    if (expected === undefined || currentPassword !== expected) {
      return { ok: false, error: 'Mot de passe actuel incorrect.' };
    }
    if (!newPassword || newPassword.trim().length < 6) {
      return { ok: false, error: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' };
    }
    const overrides = getLocalPasswords();
    saveLocalPasswords({ ...overrides, [acct.username]: newPassword.trim() });
    appendLocalAuditLog(
      'bldg-e36',
      { fullName: acct.fullName, role: acct.role },
      'CHANGE_PASSWORD',
      'user',
      `Mot de passe modifié pour @${acct.username}`
    );
    return { ok: true };
  }
  return res;
}

export const fetchUsersRemote = async (): Promise<ManagedUser[]> => {
  const res = await apiRequest<{ users: ManagedUser[] }>('/api/users');
  if (!res.ok && res.offline) {
    return getLocalUsers();
  }
  return res.ok && res.data ? res.data.users : [];
};

export const createUserRemote = async (
  buildingId: string,
  payload: { username: string; fullName: string; role: BureauRole; password: string }
): Promise<{ ok: boolean; data?: { user: ManagedUser }; error?: string }> => {
  const res = await apiRequest<{ user: ManagedUser }>(`/api/users?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (!res.ok && res.offline) {
    const cleanUsername = String(payload.username || '').trim().toLowerCase();
    if (!cleanUsername || cleanUsername.length < 3) {
      return { ok: false, error: "L'identifiant doit contenir au moins 3 caractères." };
    }
    if (!['president', 'treasurer', 'technical'].includes(payload.role)) {
      return { ok: false, error: 'Rôle invalide.' };
    }
    if (!payload.password || payload.password.trim().length < 6) {
      return { ok: false, error: 'Le mot de passe doit contenir au moins 6 caractères.' };
    }
    const users = getLocalUsers();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      return { ok: false, error: 'Cet identifiant existe déjà.' };
    }
    const created: ManagedUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: cleanUsername,
      fullName: payload.fullName.trim(),
      role: payload.role,
      createdAt: new Date().toISOString(),
    };
    saveLocalUsers([...users, created]);
    saveLocalPasswords({ ...getLocalPasswords(), [cleanUsername]: payload.password.trim() });
    const status = getLocalServerStatus();
    appendLocalAuditLog(
      buildingId,
      { fullName: status.user.fullName, role: status.role },
      'CREATE_USER',
      'user',
      `Création compte ${cleanUsername} (${payload.role})`
    );
    return { ok: true, data: { user: created } };
  }
  return res;
};

export const deleteUserRemote = async (
  buildingId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> => {
  const res = await apiRequest(`/api/users/${encodeURIComponent(userId)}?buildingId=${encodeURIComponent(buildingId)}`, {
    method: 'DELETE',
  });
  if (!res.ok && res.offline) {
    const users = getLocalUsers();
    const target = users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: 'Compte introuvable.' };
    const status = getLocalServerStatus();
    if (target.id === status.user.id || target.username === status.user.username) {
      return { ok: false, error: 'Impossible de supprimer votre propre compte actif.' };
    }
    if (target.role === 'president' && users.filter((u) => u.role === 'president').length <= 1) {
      return { ok: false, error: 'Au moins un compte Président doit rester actif.' };
    }
    saveLocalUsers(users.filter((u) => u.id !== userId));
    const overrides = { ...getLocalPasswords() };
    delete overrides[target.username];
    saveLocalPasswords(overrides);
    appendLocalAuditLog(
      buildingId,
      { fullName: status.user.fullName, role: status.role },
      'DELETE_USER',
      'user',
      `Suppression compte ${target.username}`
    );
    return { ok: true };
  }
  return res;
};

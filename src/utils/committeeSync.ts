import { Apartment, BuildingInfo, BureauRole, SyndicCommittee } from '../types';

export function cleanSyncPhone(phone?: string | null): string {
  const raw = String(phone || '').trim();
  if (!raw || raw === '-' || raw.includes('•')) return '';
  return raw;
}

export function normalizePhoneDigits(phone?: string | null): string {
  const clean = cleanSyncPhone(phone);
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  return digits.length >= 8 ? digits : '';
}

export function normalizeMemberName(name?: string | null): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^\s*(m\.|mr\.?|mme\.?|mlle\.?|dr\.?|pr\.?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function getApartmentContactPhone(apt?: Apartment | null): string {
  if (!apt) return '';
  const ownerPhone = cleanSyncPhone(apt.resident?.phone);
  if (ownerPhone) return ownerPhone;
  const tenantPhone = cleanSyncPhone(apt.tenant?.phone);
  return tenantPhone;
}

/**
 * Reconciles building.syndicPresident / syndicPhone / committee with apartments on read/load.
 * Safely preserves unmasked committee phones when apartments are masked in Resident view.
 */
export function reconcileCommitteeState(
  building: BuildingInfo,
  apartments: Apartment[]
): { building: BuildingInfo; apartments: Apartment[] } {
  const apts = Array.isArray(apartments) ? apartments : [];
  const rawCommittee: Partial<SyndicCommittee> = building.committee || {};

  const usedAptIds = new Set<string>();

  const resolveRoleApt = (
    role: BureauRole,
    explicitAptId: string | undefined,
    currentName: string | undefined,
    currentPhone: string | undefined,
    noteRegex: RegExp
  ): Apartment | null => {
    if (explicitAptId === 'none' || explicitAptId === 'manual') {
      return null;
    }
    if (explicitAptId) {
      const byId = apts.find((a) => a.id === explicitAptId);
      if (byId) {
        usedAptIds.add(byId.id);
        return byId;
      }
    }

    const byRole = apts.find((a) => !usedAptIds.has(a.id) && a.resident?.syndicRole === role);
    if (byRole) {
      usedAptIds.add(byRole.id);
      return byRole;
    }

    const normName = normalizeMemberName(currentName);
    if (normName) {
      const byName = apts.find(
        (a) => !usedAptIds.has(a.id) && normalizeMemberName(a.resident?.name) === normName
      );
      if (byName) {
        usedAptIds.add(byName.id);
        return byName;
      }
    }

    const normPhone = normalizePhoneDigits(currentPhone);
    if (normPhone) {
      const byPhone = apts.find(
        (a) =>
          !usedAptIds.has(a.id) &&
          normalizePhoneDigits(getApartmentContactPhone(a)) === normPhone
      );
      if (byPhone) {
        usedAptIds.add(byPhone.id);
        return byPhone;
      }
    }

    const byNotes = apts.find(
      (a) =>
        !usedAptIds.has(a.id) &&
        Boolean(a.resident?.isSyndicMember) &&
        noteRegex.test(String(a.notes || ''))
    );
    if (byNotes) {
      usedAptIds.add(byNotes.id);
      return byNotes;
    }

    return null;
  };

  const presCurrentName = rawCommittee.president || building.syndicPresident || '';
  const presCurrentPhone = rawCommittee.presidentPhone || building.syndicPhone || '';

  const presApt = resolveRoleApt(
    'president',
    rawCommittee.presidentApartmentId,
    presCurrentName,
    presCurrentPhone,
    /pr[eé]sident|responsable\s+du\s+b[aâ]timent/i
  );

  const treasApt = resolveRoleApt(
    'treasurer',
    rawCommittee.treasurerApartmentId,
    rawCommittee.treasurer,
    rawCommittee.treasurerPhone,
    /tr[eé]sorier|finance/i
  );

  const techApt = resolveRoleApt(
    'technical',
    rawCommittee.technicalLeadApartmentId,
    rawCommittee.technicalLead,
    rawCommittee.technicalLeadPhone,
    /technique|maintenance/i
  );

  const presAptPhone = getApartmentContactPhone(presApt);
  const treasAptPhone = getApartmentContactPhone(treasApt);
  const techAptPhone = getApartmentContactPhone(techApt);

  const nextPresident = (presApt?.resident?.name || presCurrentName || '').trim();
  const nextPresidentPhone = presAptPhone || cleanSyncPhone(presCurrentPhone);

  const nextTreasurer = (treasApt?.resident?.name || rawCommittee.treasurer || '').trim();
  const nextTreasurerPhone = treasAptPhone || cleanSyncPhone(rawCommittee.treasurerPhone);

  const nextTech = (techApt?.resident?.name || rawCommittee.technicalLead || '').trim();
  const nextTechPhone = techAptPhone || cleanSyncPhone(rawCommittee.technicalLeadPhone);

  const nextCommittee: SyndicCommittee = {
    president: nextPresident,
    presidentPhone: nextPresidentPhone,
    presidentApartmentId: presApt ? presApt.id : rawCommittee.presidentApartmentId,
    treasurer: nextTreasurer,
    treasurerPhone: nextTreasurerPhone,
    treasurerApartmentId: treasApt ? treasApt.id : rawCommittee.treasurerApartmentId,
    technicalLead: nextTech,
    technicalLeadPhone: nextTechPhone,
    technicalLeadApartmentId: techApt ? techApt.id : rawCommittee.technicalLeadApartmentId,
  };

  const nextBuilding: BuildingInfo = {
    ...building,
    syndicPresident: nextPresident,
    syndicPhone: nextPresidentPhone,
    committee: nextCommittee,
  };

  const nextApartments = apts.map((apt) => {
    const matchedRole: BureauRole | undefined =
      presApt?.id === apt.id
        ? 'president'
        : treasApt?.id === apt.id
        ? 'treasurer'
        : techApt?.id === apt.id
        ? 'technical'
        : undefined;

    if (matchedRole) {
      return {
        ...apt,
        resident: {
          ...apt.resident,
          isSyndicMember: true,
          syndicRole: matchedRole,
          ...(matchedRole === 'president' &&
          !cleanSyncPhone(apt.resident.phone) &&
          !String(apt.resident.phone || '').includes('•') &&
          nextPresidentPhone
            ? { phone: nextPresidentPhone }
            : {}),
          ...(matchedRole === 'treasurer' &&
          !cleanSyncPhone(apt.resident.phone) &&
          !String(apt.resident.phone || '').includes('•') &&
          nextTreasurerPhone
            ? { phone: nextTreasurerPhone }
            : {}),
          ...(matchedRole === 'technical' &&
          !cleanSyncPhone(apt.resident.phone) &&
          !String(apt.resident.phone || '').includes('•') &&
          nextTechPhone
            ? { phone: nextTechPhone }
            : {}),
        },
      };
    }

    return apt;
  });

  return { building: nextBuilding, apartments: nextApartments };
}

/**
 * Propagates changes made in Settings (Building & Committee) onto Apartments.
 */
export function applyCommitteeUpdateToApartments(
  nextBuildingInput: BuildingInfo,
  apartments: Apartment[]
): { building: BuildingInfo; apartments: Apartment[] } {
  const apts = Array.isArray(apartments) ? apartments : [];
  const rawC = nextBuildingInput.committee || {
    president: nextBuildingInput.syndicPresident,
    presidentPhone: nextBuildingInput.syndicPhone,
    treasurer: '',
    technicalLead: '',
  };

  const findApt = (aptId?: string) =>
    aptId && aptId !== 'none' && aptId !== 'manual'
      ? apts.find((a) => a.id === aptId) || null
      : null;

  const presApt = findApt(rawC.presidentApartmentId);
  const treasApt = findApt(rawC.treasurerApartmentId);
  const techApt = findApt(rawC.technicalLeadApartmentId);

  const presName = (
    nextBuildingInput.syndicPresident ||
    rawC.president ||
    presApt?.resident?.name ||
    ''
  ).trim();
  const presPhone =
    cleanSyncPhone(nextBuildingInput.syndicPhone || rawC.presidentPhone) ||
    getApartmentContactPhone(presApt);

  const treasName =
    rawC.treasurerApartmentId === 'none'
      ? ''
      : (rawC.treasurer || treasApt?.resident?.name || '').trim();
  const treasPhone =
    rawC.treasurerApartmentId === 'none'
      ? ''
      : cleanSyncPhone(rawC.treasurerPhone) || getApartmentContactPhone(treasApt);

  const techName =
    rawC.technicalLeadApartmentId === 'none'
      ? ''
      : (rawC.technicalLead || techApt?.resident?.name || '').trim();
  const techPhone =
    rawC.technicalLeadApartmentId === 'none'
      ? ''
      : cleanSyncPhone(rawC.technicalLeadPhone) || getApartmentContactPhone(techApt);

  const syncedCommittee: SyndicCommittee = {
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

  const syncedBuilding: BuildingInfo = {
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
          syndicRole: 'president' as BureauRole,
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
          syndicRole: 'treasurer' as BureauRole,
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
          syndicRole: 'technical' as BureauRole,
        },
      };
    }

    if (apt.resident?.syndicRole) {
      const { syndicRole: _removed, ...restResident } = apt.resident;
      return {
        ...apt,
        resident: {
          ...restResident,
          isSyndicMember: false,
        },
      };
    }

    return apt;
  });

  return { building: syncedBuilding, apartments: syncedApartments };
}

/**
 * Propagates changes made on a single Apartment (name, phone, or Bureau role) onto Building & Committee.
 */
export function applyApartmentUpdateToCommittee(
  updatedAptInput: Apartment,
  building: BuildingInfo,
  apartments: Apartment[]
): { apartment: Apartment; building: BuildingInfo; apartments: Apartment[] } {
  const reconciled = reconcileCommitteeState(building, apartments);
  const currentCommittee = { ...(reconciled.building.committee!) };

  const wasPresident = currentCommittee.presidentApartmentId === updatedAptInput.id;
  const wasTreasurer = currentCommittee.treasurerApartmentId === updatedAptInput.id;
  const wasTech = currentCommittee.technicalLeadApartmentId === updatedAptInput.id;
  const previousRole: BureauRole | undefined = wasPresident
    ? 'president'
    : wasTreasurer
    ? 'treasurer'
    : wasTech
    ? 'technical'
    : undefined;

  const explicitlyRemovedFromSyndic = updatedAptInput.resident?.isSyndicMember === false;
  const desiredRole: BureauRole | undefined = explicitlyRemovedFromSyndic
    ? undefined
    : updatedAptInput.resident?.syndicRole ?? previousRole;
  const aptName = String(updatedAptInput.resident?.name || '').trim();
  const aptPhone = getApartmentContactPhone(updatedAptInput);

  // Clear old role slot if this apartment moved away from its previous Bureau role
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

  // Apply new/updated role data onto Committee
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

  const finalUpdatedApt: Apartment = {
    ...updatedAptInput,
    resident: {
      ...updatedAptInput.resident,
      isSyndicMember: desiredRole ? true : Boolean(updatedAptInput.resident?.isSyndicMember),
      ...(desiredRole ? { syndicRole: desiredRole } : { syndicRole: undefined }),
    },
  };

  const exists = reconciled.apartments.some((a) => a.id === finalUpdatedApt.id);
  const baseApts = exists
    ? reconciled.apartments.map((a) => (a.id === finalUpdatedApt.id ? finalUpdatedApt : a))
    : [...reconciled.apartments, finalUpdatedApt];

  // Clear duplicate syndicRole on any other apartment if another apartment previously held desiredRole
  const cleanedApts = baseApts.map((a) => {
    if (a.id !== finalUpdatedApt.id && desiredRole && a.resident?.syndicRole === desiredRole) {
      const { syndicRole: _oldRole, ...restRes } = a.resident;
      return {
        ...a,
        resident: {
          ...restRes,
          isSyndicMember: false,
        },
      };
    }
    return a;
  });

  const syncedBuilding: BuildingInfo = {
    ...reconciled.building,
    syndicPresident: currentCommittee.president || reconciled.building.syndicPresident,
    syndicPhone:
      currentCommittee.presidentApartmentId === 'none'
        ? ''
        : currentCommittee.presidentPhone,
    committee: currentCommittee,
  };

  return {
    apartment: finalUpdatedApt,
    building: syncedBuilding,
    apartments: cleanedApts,
  };
}

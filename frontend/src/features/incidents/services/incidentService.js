import { getIncidents, updateIncident } from "../../../services/api";

export function fetchSecurityIncidents(signal) {
  return getIncidents(signal);
}

export function confirmIncidentStatus(id, status, signal) {
  return updateIncident(id, status, signal);
}

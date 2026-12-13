// Polls an investigation while the backend workflow is running so the UI reflects real progress.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, ACTIVE_STATUSES } from "../services/api.js";

export function useInvestigation(id, { interval = 1500 } = {}) {
  const [incident, setIncident] = useState(null);
  const [error, setError] = useState("");
  const timer = useRef(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const data = await api.getInvestigation(id);
      setIncident(data);
      setError("");
      if (ACTIVE_STATUSES.includes(data.status)) timer.current = setTimeout(load, interval);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id, interval]);

  useEffect(() => {
    setIncident(null);
    load();
    return () => clearTimeout(timer.current);
  }, [load]);

  return { incident, setIncident, error, reload: load };
}

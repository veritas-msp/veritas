import { createContext, useContext, useState, useMemo } from "react";
const MonitoringContext = createContext(null);
export const useMonitoringContext = () => useContext(MonitoringContext);
export function EphemeralMonitoringProvider({
  children,
  initialConfig = null,
  initialData = null,
  refreshDraftStatus = null,
}) {
  const [monitoringConfig, setMonitoringConfig] = useState(initialConfig);
  const [monitoringData, setMonitoringData] = useState(initialData || {});
  const resetComplet = async () => {
    setMonitoringConfig(null);
    setMonitoringData({});
  };
  const value = useMemo(
    () => ({
      monitoringConfig,
      setMonitoringConfig,
      monitoringData,
      setMonitoringData,
      refreshDraftStatus,
      resetComplet,
      resetMonitoring: resetComplet,
      isIntroForm: !monitoringConfig,
    }),
    [monitoringConfig, monitoringData, refreshDraftStatus],
  );
  return <MonitoringContext.Provider value={value}>{children}</MonitoringContext.Provider>;
}

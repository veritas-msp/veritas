import { Navigate } from "react-router-dom";
import { useVeritasEdition } from "../../hooks/useVeritasEdition";

/**
 * Portal page of a Veritas Pro feature (projects, documents). In Community the menu hides it and a
 * direct link goes back to the dashboard.
 */
export default function PortalProRoute({ children }) {
  const { isCommunity, loaded } = useVeritasEdition();
  if (!loaded) return null;
  if (isCommunity) return <Navigate to="/client" replace />;
  return children;
}

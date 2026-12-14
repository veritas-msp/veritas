import AdminTickets from "../tickets/AdminTickets";
export default function AdminCollectorsSettings({ isCommunity = false }) {
  return <AdminTickets isCommunity={isCommunity} restrictedView="collectors" />;
}

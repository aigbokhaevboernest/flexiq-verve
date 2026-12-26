import { Navigate, useLocation } from "react-router-dom";
import { parsePayRequest, savePayRequest } from "@/lib/payRequest";

/** Where a request link lands. Signing in (if needed) happens on the way to the transfer page. */
const Pay = () => {
  const request = parsePayRequest(useLocation().search);
  if (!request) return <Navigate to="/dashboard" replace />;
  savePayRequest(request);
  return <Navigate to="/dashboard/local" replace />;
};

export default Pay;

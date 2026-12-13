import { lazy, Suspense } from "react";
import { Routes, Route, Link } from "react-router-dom";
import Layout from "./components/Layout.jsx";
import { Spinner } from "./components/ui.jsx";

// Pages are loaded on demand to keep the first download small
const Dashboard = lazy(() => import("./pages/Dashboard.jsx"));
const Investigate = lazy(() => import("./pages/Investigate.jsx"));
const KnowledgeBase = lazy(() => import("./pages/KnowledgeBase.jsx"));
const IncidentHistory = lazy(() => import("./pages/IncidentHistory.jsx"));
const AgentWorkflow = lazy(() => import("./pages/AgentWorkflow.jsx"));
const Evaluations = lazy(() => import("./pages/Evaluations.jsx"));

function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-semibold text-white">Page not found</h1>
      <Link to="/" className="mt-4 inline-block text-blue-400">Go to dashboard</Link>
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20 text-slate-400"><Spinner className="h-6 w-6" /></div>}>
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/investigate" element={<Investigate />} />
        <Route path="/knowledge" element={<KnowledgeBase />} />
        <Route path="/history" element={<IncidentHistory />} />
        <Route path="/history/:id" element={<IncidentHistory />} />
        <Route path="/workflow" element={<AgentWorkflow />} />
        <Route path="/evaluation" element={<Evaluations />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
    </Suspense>
  );
}

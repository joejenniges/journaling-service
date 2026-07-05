import { BrowserRouter, Routes, Route } from "react-router-dom";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import JournalView from "./pages/JournalView";
import JournalEdit from "./pages/JournalEdit";
import Search from "./pages/Search";
import AdminJournals from "./pages/AdminJournals";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          <Route index element={<Dashboard />} />
          <Route path="journals/new" element={<JournalEdit />} />
          <Route path="journals/:id" element={<JournalView />} />
          <Route path="journals/:id/edit" element={<JournalEdit />} />
          <Route path="search" element={<Search />} />
          <Route path="admin" element={<ProtectedRoute adminOnly><AdminJournals /></ProtectedRoute>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

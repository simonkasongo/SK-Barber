import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import './index.css'
import Home from './pages/Home'
import Booking from './pages/Booking'
import MyAppointments from './pages/MyAppointments'
import Login from './pages/admin/Login'
import AdminLayout from './pages/admin/AdminLayout'
import PublicLayout from './components/PublicLayout'
import Dashboard from './pages/admin/Dashboard'
import Appointments from './pages/admin/Appointments'
import Clients from './pages/admin/Clients'
import Availability from './pages/admin/Availability'
import Services from './pages/admin/Services'
import Stats from './pages/admin/Stats'
import Settings from './pages/admin/Settings'
import Photos from './pages/admin/Photos'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/reserver" element={<Booking />} />
          <Route path="/mes-rdv" element={<MyAppointments />} />
        </Route>
        <Route path="/admin/login" element={<Login />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="rendez-vous" element={<Appointments />} />
          <Route path="clients" element={<Clients />} />
          <Route path="disponibilites" element={<Availability />} />
          <Route path="prestations" element={<Services />} />
          <Route path="photos" element={<Photos />} />
          <Route path="statistiques" element={<Stats />} />
          <Route path="parametres" element={<Settings />} />
        </Route>
        <Route path="*" element={<PublicLayout />}><Route path="*" element={<Home />} /></Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
)

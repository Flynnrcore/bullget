import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth';
import { ActiveHouseholdProvider } from './household/ActiveHouseholdProvider';
import { MainPage } from '../pages/MainPage';
import { AuthPage } from '../pages/AuthPage';
import { HouseholdInvitationPage } from '../pages/HouseholdInvitationPage/HouseholdInvitationPage';

const CabinetPage = lazy(() =>
  import('../pages/CabinetPage').then(({ CabinetPage }) => ({ default: CabinetPage })),
);

export const AppRouter = () => (
  <BrowserRouter>
    <AuthProvider>
      <ActiveHouseholdProvider>
        <Routes>
          <Route path="/" element={<MainPage />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route element={<RequireAuth />}>
            <Route path="/invite/:token" element={<HouseholdInvitationPage />} />
            <Route path="/cabinet" element={<Navigate to="/cabinet/overview" replace />} />
            <Route
              path="/cabinet/:section"
              element={
                <Suspense fallback={<main className="cabinet-page">Загрузка кабинета...</main>}>
                  <CabinetPage />
                </Suspense>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ActiveHouseholdProvider>
    </AuthProvider>
  </BrowserRouter>
);

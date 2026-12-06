import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { SocketProvider } from './context/SocketContext';
import { NotificationProvider } from './context/NotificationContext';
import { ToastProvider } from './components/ui/Toast';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { AppShell } from './components/layout/AppShell';
import { AppLoader, type LoadingStage } from './components/three/AppLoader';
import { Skeleton } from './components/ui/Skeleton';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const MeetingsPage = lazy(() =>
  import('./pages/MeetingsPage').then((m) => ({ default: m.MeetingsPage }))
);
const MeetingRoomPage = lazy(() =>
  import('./pages/MeetingRoomPage').then((m) => ({ default: m.MeetingRoomPage }))
);
const RoomsPage = lazy(() => import('./pages/RoomsPage').then((m) => ({ default: m.RoomsPage })));
const MessagesPage = lazy(() =>
  import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage }))
);
const WhiteboardPage = lazy(() =>
  import('./pages/WhiteboardPage').then((m) => ({ default: m.WhiteboardPage }))
);
const FilesPage = lazy(() => import('./pages/FilesPage').then((m) => ({ default: m.FilesPage })));
const AiAssistantPage = lazy(() =>
  import('./pages/AiAssistantPage').then((m) => ({ default: m.AiAssistantPage }))
);
const TasksPage = lazy(() => import('./pages/TasksPage').then((m) => ({ default: m.TasksPage })));
const CalendarPage = lazy(() =>
  import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const ContactsPage = lazy(() =>
  import('./pages/ContactsPage').then((m) => ({ default: m.ContactsPage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const INITIAL_STAGES: LoadingStage[] = [
  { id: 'init', label: 'Initializing application', status: 'active' },
  { id: 'server', label: 'Checking server connection', status: 'pending' },
  { id: 'session', label: 'Loading authentication & workspace', status: 'pending' },
  { id: 'tools', label: 'Preparing collaboration tools', status: 'pending' },
];

const AppRouter: React.FC = () => {
  const { isAuthenticated, bootstrapSession } = useAuth();
  const [stages, setStages] = useState<LoadingStage[]>(INITIAL_STAGES);
  const [bootDone, setBootDone] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const setStage = (id: string, status: LoadingStage['status']) => {
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, status } : s)));
  };

  const runBootstrap = useCallback(async () => {
    setStages(INITIAL_STAGES);
    setBootError(null);
    setBootDone(false);

    try {
      setStage('init', 'done');
      setStage('server', 'active');

      const healthRes = await fetch('/api/v1/health');
      if (!healthRes.ok) {
        throw new Error(`API server returned status ${healthRes.status}`);
      }
      setStage('server', 'done');
      setStage('session', 'active');

      await bootstrapSession();
      setStage('session', 'done');
      setStage('tools', 'active');

      setStage('tools', 'done');
      setBootDone(true);
    } catch (err) {
      setStage('server', 'error');
      setBootError(
        err instanceof Error
          ? `Unable to reach NEXORA backend: ${err.message}`
          : 'Unable to reach NEXORA backend.'
      );
    }
  }, [bootstrapSession]);

  useEffect(() => {
    runBootstrap();
  }, [runBootstrap]);

  if (!bootDone) {
    return <AppLoader stages={stages} errorMessage={bootError} onRetry={runBootstrap} />;
  }

  return (
    <ErrorBoundary>
      <Suspense
        fallback={
          <div className="p-6">
            <Skeleton className="h-[70vh] w-full" />
          </div>
        }
      >
        {!isAuthenticated ? (
          <Routes>
            <Route path="*" element={<AuthPage />} />
          </Routes>
        ) : (
          <Routes>
            <Route element={<AppShell />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/meetings" element={<MeetingsPage />} />
              <Route path="/meetings/:code" element={<MeetingRoomPage />} />
              <Route path="/rooms" element={<RoomsPage />} />
              <Route path="/messages" element={<MessagesPage />} />
              <Route path="/whiteboard" element={<WhiteboardPage />} />
              <Route path="/files" element={<FilesPage />} />
              <Route path="/ai" element={<AiAssistantPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/contacts" element={<ContactsPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        )}
      </Suspense>
    </ErrorBoundary>
  );
};

export const App: React.FC = () => {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <SocketProvider>
              <NotificationProvider>
                <BrowserRouter>
                  <AppRouter />
                </BrowserRouter>
              </NotificationProvider>
            </SocketProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  );
};

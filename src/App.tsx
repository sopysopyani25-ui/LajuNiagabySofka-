import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { StoreProfile } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { StoreSetupScreen } from './components/StoreSetupScreen';
import { DashboardApp } from './components/DashboardApp';

function RootApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<StoreProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);

  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setProfileLoaded(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    setProfileLoaded(false);

    const profileRef = doc(db, 'profiles', user.uid);
    const unsub = onSnapshot(
      profileRef,
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as StoreProfile);
        } else {
          setProfile(null);
        }
        setProfileLoaded(true);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `profiles/${user.uid}`);
      }
    );

    return unsub;
  }, [authReady, user]);

  if (!authReady || (user && !profileLoaded)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-teal-800 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-medium text-slate-600">
            Menyiapkan data toko...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen isOffline={isOffline} />;
  }

  if (!profile) {
    return (
      <StoreSetupScreen
        user={user}
        onProfileSaved={() => {
          // onSnapshot on profiles/{uid} updates profile automatically
        }}
      />
    );
  }

  return <DashboardApp user={user} profile={profile} isOffline={isOffline} />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <RootApp />
    </ErrorBoundary>
  );
}

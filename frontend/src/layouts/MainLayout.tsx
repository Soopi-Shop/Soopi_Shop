import { Link, Outlet } from 'react-router-dom';
import { SignInButton, Show, UserButton } from '@clerk/react';
import { useAuthContext } from '../hooks/useAuthContext';

export const MainLayout = () => {
  const { isConfigured } = useAuthContext();

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b p-4 flex justify-between items-center" aria-label="Main header">
        <Link to="/" className="font-bold text-xl">Soopi Shop</Link>
        <nav aria-label="Main navigation">
          {isConfigured && (
            <>
              <Show when="signed-out">
                <SignInButton />
              </Show>
              <Show when="signed-in">
                <UserButton />
              </Show>
            </>
          )}
        </nav>
      </header>
      <main className="flex-grow p-4">
        <Outlet />
      </main>
      <footer className="border-t p-4 text-center" aria-label="Footer">
        &copy; 2026 Soopi Shop
      </footer>
    </div>
  );
};

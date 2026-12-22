// src/components/AdminRoute.tsx
import { Navigate, Outlet } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

const AdminRoute = () => {
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
    const isLoading = useAuthStore((state) => state.isLoading);
    const user = useAuthStore((state) => state.user);

    // Check if the user has admin privileges
    const isAdmin = user?.role === 'superadmin';



    if (isLoading) {
        // Show a full-screen loader while the app is initializing
        return (
            <div className="bg-primary text-center h-screen w-screen flex flex-col items-center justify-center">
                <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple mb-4"></div>
                <h2 className="text-xl font-semibold text-primary mb-2">Loading...</h2>
            </div>
        );
    }

    // If not loading, then decide whether to show the page or redirect
    return isAuthenticated ? isAdmin ? <Outlet /> : <Navigate to="/" replace /> : <Navigate to="/login" replace />;
};

export default AdminRoute;
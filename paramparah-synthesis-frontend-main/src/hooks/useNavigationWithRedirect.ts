import { useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";

export type RedirectNavigate = (path: string) => void;

export default function useNavigateWithRedirect() {
    const navigate = useNavigate();
    const location = useLocation();

    // store redirect_url permanently once captured
    const redirectRef = useRef<string | null>(null);

    // check current URL for redirect_url
    const params = new URLSearchParams(location.search);
    const currentRedirect = params.get("durl");

    // If current URL has redirect_url → update ref
    if (currentRedirect) {
        redirectRef.current = currentRedirect;
    }

    const navigateWithRedirect: RedirectNavigate = useCallback(
        (path: string) => {
            if (redirectRef.current) {
                navigate(`${path}?durl=${redirectRef.current}`);
            } else {
                navigate(path);
            }
        },
        [navigate]
    );

    return navigateWithRedirect;
}

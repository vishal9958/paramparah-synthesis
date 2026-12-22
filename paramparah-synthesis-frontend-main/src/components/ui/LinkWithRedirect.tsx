// src/components/LinkWithRedirect.jsx
import { Link, useLocation } from "react-router-dom";

interface LinkWithRedirectProps {
    to: string;
    children: React.ReactNode;
}

export default function LinkWithRedirect({ to, children, ...rest }: LinkWithRedirectProps) {
    const { search } = useLocation();

    const params = new URLSearchParams(search);
    const redirectUrl = params.get("durl");

    const finalUrl = redirectUrl
        ? `${to}?durl=${redirectUrl}`
        : to;

    return (
        <Link to={finalUrl} {...rest}>
            {children}
        </Link>
    );
}

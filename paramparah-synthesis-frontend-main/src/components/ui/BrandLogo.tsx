// src/components/ui/BrandLogo.tsx
import { Link, useLocation } from 'react-router-dom';
import { useTheme } from '../ThemeProvider';
import cogitxLogo from '/Logo.webp'; // The logo for a light background
import cogitxLogoDark from '/cogitx-log-dark.svg'; // The light-coloured logo for a dark background

interface BrandLogoProps {
    className?: string;
}

const BrandLogo = ({ className }: BrandLogoProps) => {

    const { search } = useLocation();
    const params = new URLSearchParams(search);
    const redirectUrl = params.get("durl");
    const { actualTheme } = useTheme();

    // Choose the logo based on the effective theme
    const logoSrc = actualTheme === 'dark' ? cogitxLogoDark : cogitxLogo;

    // if redirect url is present then return a tag with target blank to that url, else use LINK tage to redirect to /
    return redirectUrl ? (
        <a href={redirectUrl} target="_blank" rel="noopener noreferrer" className={className} >
            <img src={logoSrc} alt="Logo" className={className} />
        </a>
    ) : (
        <Link to="/" className={className} >
            <img src={logoSrc} alt="Logo" className={className} />
        </Link>
    );
};

export default BrandLogo;
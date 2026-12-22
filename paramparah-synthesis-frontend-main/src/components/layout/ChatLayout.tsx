// src/hoc/withChatLayout.tsx
import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';

export interface WithChatLayoutProps {
    onToggleSidebar?: () => void;
}

const withChatLayout = <P extends object>(
    WrappedComponent: React.ComponentType<P & WithChatLayoutProps>
) => {
    return (props: P) => {
        const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
        const [viewportHeight, setViewportHeight] = useState(window.innerHeight);

        useEffect(() => {
            const handleResize = () => {
                setViewportHeight(window.visualViewport ? window.visualViewport.height : window.innerHeight);
            };
            window.addEventListener('resize', handleResize);
            window.visualViewport?.addEventListener('resize', handleResize);
            handleResize();
            return () => {
                window.removeEventListener('resize', handleResize);
                window.visualViewport?.removeEventListener('resize', handleResize);
            };
        }, []);

        return (
            <div style={{ height: `${viewportHeight}px` }} className="flex w-full bg-primary overflow-hidden">
                {/* Desktop Sidebar */}
                <div className="hidden md:flex md:flex-shrink-0">
                    <Sidebar />
                </div>

                {/* Mobile Sidebar */}
                <Sidebar
                    isOpen={isMobileSidebarOpen}
                    onClose={() => setIsMobileSidebarOpen(false)}
                    isMobile={true}
                />

                {/* Main Content Area */}
                <main className="flex-1 min-w-0 flex flex-col bg-primary relative min-h-0">
                    {/* The Page Content is rendered here */}
                    <WrappedComponent
                        {...(props as P)}
                        onToggleSidebar={() => setIsMobileSidebarOpen(true)}
                    />
                </main>
            </div>
        );
    };
};

export default withChatLayout;
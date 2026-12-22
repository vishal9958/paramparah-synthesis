
interface PageLoaderProps {
    title: string;
    description?: string;
    className?: string;
}

const PageLoader = ({ title, description, className }: PageLoaderProps) => {

    return (
        <div className={`text-center h-full w-full flex flex-col items-center justify-center ${className}`}>
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-cogitx-purple mb-4"></div>
            <h2 className="text-xl font-semibold text-primary mb-2">{title}</h2>
            <p className="text-secondary">{description}</p>
        </div>
    );
}

export default PageLoader

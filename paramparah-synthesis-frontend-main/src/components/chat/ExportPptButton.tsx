import { Presentation } from 'lucide-react';

interface ExportPptButtonProps {
    disabled?: boolean;
    onClick: () => void;
}

const ExportPptButton = ({ disabled, onClick }: ExportPptButtonProps) => (
    <button
        onClick={onClick}
        disabled={disabled}
        title={disabled ? 'Send a message first to export this chat' : 'Export to PowerPoint'}
        className={`flex items-center justify-center w-9 h-9 rounded-full border transition-all duration-200 ${
            disabled
                ? 'border-transparent text-secondary bg-transparent cursor-not-allowed opacity-40'
                : 'border-default text-secondary hover:text-primary hover:bg-hover cursor-pointer'
        }`}
    >
        <Presentation className="w-5 h-5" />
    </button>
);

export default ExportPptButton;

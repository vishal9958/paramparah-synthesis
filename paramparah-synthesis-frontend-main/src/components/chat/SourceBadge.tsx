import { Database, FileText } from 'lucide-react';
import type { ResponseSource } from '../../types';

interface SourceBadgeProps {
    source: ResponseSource;
}

const SourceBadge = ({ source }: SourceBadgeProps) => {
    if (!source) return null;

    if (source === 'both') {
        return (
            <span
                title="Answered from your database and documents"
                className="inline-flex items-center justify-center gap-0.5 w-auto px-0.5 h-5 rounded text-cogitx-purple-600 dark:text-cogitx-purple-400"
            >
                <Database size={13} strokeWidth={2.25} />
                <FileText size={13} strokeWidth={2.25} className="text-blue-600 dark:text-blue-400" />
            </span>
        );
    }

    const isDb = source === 'db';
    const Icon = isDb ? Database : FileText;
    const label = isDb ? 'Answered from your database' : 'Answered from documents';

    return (
        <span
            title={label}
            className={`inline-flex items-center justify-center w-5 h-5 rounded ${
                isDb
                    ? 'text-cogitx-purple-600 dark:text-cogitx-purple-400'
                    : 'text-blue-600 dark:text-blue-400'
            }`}
        >
            <Icon size={13} strokeWidth={2.25} />
        </span>
    );
};

export default SourceBadge;

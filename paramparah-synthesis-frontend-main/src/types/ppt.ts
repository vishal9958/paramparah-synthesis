export interface PptSlide {
    title?: string;
    [key: string]: any;
}

export interface PptIR {
    title: string;
    subtitle: string;
    appendix: boolean;
    slides: PptSlide[];
}

export interface PptBlobInfo {
    blob_name: string;
    url: string;
    sas_url: string;
    expires_at: string;
    container: string;
}

export interface PptGenerateRequest {
    conversation_id: string;
    title: string;
    subtitle: string;
    appendix?: boolean;
    upload?: boolean;
    include_pptx?: boolean;
}

export interface PptEditRequest {
    ir: PptIR;
    prompt: string;
    model?: string | null;
    upload?: boolean;
    include_pptx?: boolean;
}

export interface PptGenerateResponse {
    ir: PptIR;
    slide_count: number;
    download_url?: string;
    blob?: PptBlobInfo;
    pptx_base64?: string;
}

export interface PptEditResponse {
    ir: PptIR;
    applied: string[];
    warnings: string[];
    model: string;
    download_url?: string;
    blob?: PptBlobInfo;
    pptx_base64?: string;
}

export interface PptScopeResponse {
    in_scope: string[];
    note: string;
}

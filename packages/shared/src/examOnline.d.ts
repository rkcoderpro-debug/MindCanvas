export declare const ONLINE_TYPES: readonly ["mcq", "blank", "numeric", "short", "essay", "truefalse"];
export type OnlineType = typeof ONLINE_TYPES[number];
export type OriginalInfo = {
    id: string;
    name: string;
    mimeType: string;
    size: number;
    role: "template" | "material";
    textOnly?: boolean;
};
export type ExamVisual = {
    kind: "table";
    caption: string;
    headers: string[];
    rows: string[][];
} | {
    kind: "image";
    caption: string;
    alt: string;
    dataUrl: string;
} | {
    kind: "wave";
    caption: string;
    alt: string;
    xLabel: string;
    yLabel: string;
    cycles: number;
    phase: number;
    markers: {
        x: number;
        label: string;
    }[];
} | {
    kind: "diagram";
    caption: string;
    alt: string;
    segments: {
        from: [number, number];
        to: [number, number];
        dashed: boolean;
    }[];
    labels: {
        at: [number, number];
        text: string;
    }[];
};
export type TrueFalsePart = {
    id: string;
    prompt: string;
    correct: boolean;
    explanation: string;
};
export type OnlineQuestion = {
    id: string;
    type: OnlineType;
    section: string;
    sectionInstructions?: string;
    number?: string;
    responseFormat?: "digitCode";
    prompt: string;
    points: number;
    options: string[];
    correctIndex: number | null;
    answer: string;
    explanation: string;
    acceptedAnswers: string[];
    caseSensitive: boolean;
    visuals?: ExamVisual[];
    trueFalse?: {
        parts: TrueFalsePart[];
        scoreByCorrect: number[];
    };
    blanks: {
        id: string;
        label: string;
        acceptedAnswers: string[];
        caseSensitive: boolean;
    }[];
    numeric: {
        value: number;
        absoluteTolerance: number;
        relativeTolerance: number;
        units: string[];
        unitRequired: boolean;
    } | null;
    rubric: {
        criterion: string;
        points: number;
    }[];
    references: {
        fileId: string;
        page: number | null;
        excerpt: string;
    }[];
};
export type OnlineExam = {
    id: string;
    revision: string;
    schemaVersion?: 2;
    totalPoints?: number;
    reviewIssues?: string[];
    title: string;
    description: string;
    durationMinutes: number | null;
    questions: OnlineQuestion[];
    sources: OriginalInfo[];
    warnings: string[];
    createdAt: string;
};
export type OnlineResponse = {
    choice?: number;
    text?: string;
    unit?: string;
    blanks?: Record<string, string>;
    statements?: Record<string, boolean>;
};
export type OnlineAttempt = {
    examId: string;
    revision: string;
    startedAt: number;
    endsAt: number | null;
    submittedAt: number | null;
    responses: Record<string, OnlineResponse>;
    selfScores: Record<string, number>;
};
export declare const normalizeAnswer: (value: string, caseSensitive?: boolean) => string;
export declare function validateOriginalInfos(value: unknown): OriginalInfo[];
export declare function examPointUnits(points: number): number;
export declare function validateTrueFalseBand(value: unknown, count: number, max: number): number[];
export declare function validateOnlineExam(value: unknown, sources: OriginalInfo[], maxQuestions?: number, flexibleChoices?: boolean): Omit<OnlineExam, "id" | "revision" | "createdAt" | "sources">;
export declare function parseOnlineExam(raw: string, sources: OriginalInfo[], maxQuestions: number): {
    sources?: OriginalInfo[] | undefined;
    schemaVersion?: 2 | undefined;
    totalPoints?: number | undefined;
    reviewIssues?: string[] | undefined;
    title: string;
    description: string;
    durationMinutes: number | null;
    questions: OnlineQuestion[];
    warnings: string[];
};
export declare function appendOnlineQuestionImage(raw: string, questionId: string, image: Extract<ExamVisual, {
    kind: "image";
}>): string;
export declare const onlineTotalPoints: (exam: Pick<OnlineExam, "totalPoints"> & {
    questions: {
        points: number;
    }[];
}) => number;
export declare function gradeOnlineQuestion(question: OnlineQuestion, response?: OnlineResponse, selfScore?: number): {
    score: number;
    max: number;
    manual: boolean;
    pending: boolean;
};
export declare function onlineAttemptResult(exam: OnlineExam, attempt: OnlineAttempt): {
    score: number;
    total: number;
    pending: number;
    autoScore: number;
    autoTotal: number;
    grades: {
        score: number;
        max: number;
        manual: boolean;
        pending: boolean;
    }[];
};
export type OnlineQuestionPaper = Pick<OnlineQuestion, "id" | "type" | "section" | "sectionInstructions" | "number" | "responseFormat" | "prompt" | "points" | "options" | "visuals"> & {
    shortInput: boolean;
    blanks: Array<Pick<OnlineQuestion["blanks"][number], "id" | "label">>;
    numeric: {
        hasUnit: boolean;
        unitRequired: boolean;
    } | null;
    trueFalse?: {
        parts: Array<Pick<TrueFalsePart, "id" | "prompt">>;
    };
};
export type OnlineExamPaper = Pick<OnlineExam, "id" | "revision" | "title" | "description" | "durationMinutes" | "totalPoints" | "reviewIssues"> & {
    questions: OnlineQuestionPaper[];
};
export declare function onlineExamPaper(exam: OnlineExam): OnlineExamPaper;
export declare function validateOnlineAttempt(exam: OnlineExam | OnlineExamPaper, value: OnlineAttempt): OnlineAttempt;

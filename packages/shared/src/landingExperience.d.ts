export const landingSections: readonly ["hero", "canvas", "quiz", "lab", "takenote", "exam", "files", "music", "features", "creator", "footer"];
export type LandingSection = typeof landingSections[number];
export const landingAssetSlots: readonly ["board", "cards", "quiz", "lab", "labCover", "takenote", "exam", "portrait", "logo", "musicCover"];

export type LandingAsset = { path: string; name: string };
export type LandingFile = LandingAsset & { id: string; folders: string[] };
export type LandingFeature = { id: string; title: string; description: string; asset?: LandingAsset; href?: string };
export type LandingContent = {
  copy: Partial<Record<LandingSection, { title: string; description: string }>>;
  assets: Partial<Record<typeof landingAssetSlots[number], LandingAsset>>;
  boardFiles: Record<string, LandingAsset>;
  boardViews: Partial<Record<"sources" | "capture" | "mindmap", { x: number; y: number; width: number; height: number }>>;
  files: LandingFile[];
  features: LandingFeature[];
  themes: string[];
  takenotePrompt: string;
  examPrompt: string;
  playlist: string;
  facebook: string;
  zalo: string;
};
export type LandingAdminState = { revision: number; draft: LandingContent | null; published: LandingContent | null; hasPrevious: boolean };
export type LandingAssetUrls = Record<string, string>;

export declare function landingAssetPaths(content: LandingContent): string[];

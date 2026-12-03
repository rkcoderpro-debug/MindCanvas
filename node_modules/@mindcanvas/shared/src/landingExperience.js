export const landingSections = ["hero", "canvas", "quiz", "lab", "takenote", "exam", "files", "music", "features", "creator", "footer"];
export const landingAssetSlots = ["board", "cards", "quiz", "lab", "labCover", "takenote", "exam", "portrait", "logo", "musicCover"];

export function landingAssetPaths(content) {
  return [...new Set([
    ...Object.values(content.assets), ...Object.values(content.boardFiles), ...content.files,
    ...content.features.flatMap(feature => feature.asset ? [feature.asset] : []),
  ].map(asset => asset.path))];
}

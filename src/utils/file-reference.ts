// Display-only key for saved brand URLs. Library writes require a numeric file ID.
export default function fileReferenceId(url: string): string {
  return `file-url:${url}`;
}

export function usePublishStatus(status: string): { canPublish: boolean } {
  return { canPublish: status === 'Draft' };
}

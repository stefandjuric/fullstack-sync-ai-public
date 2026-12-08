import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { usePublishStatus } from '../hooks/usePublishStatus';

describe('usePublishStatus', () => {
  it('allows publish only for Draft', () => {
    const { result } = renderHook(() => usePublishStatus('Draft'));
    expect(result.current.canPublish).toBe(true);
  });
});

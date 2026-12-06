import { describe as suite, expect as assertThat, it as spec } from 'vitest';

suite('aliased suite', () => {
  spec('aliased case', () => {
    assertThat(2 + 2).toEqual(4);
  });
});

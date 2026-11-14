import { describe, expect, it } from 'bun:test';

import { icons } from '@visor/cli-shared/theme/icons';
import { getVersionItems } from '@visor/cli-shared/views/packages/upgrade/version-items';

describe('getVersionItems', () => {
  it('builds fuzzy select items for versions', () => {
    expect(getVersionItems('1.0.0', ['2.0.0', '1.1.0', '1.0.1'])).toEqual([
      { label: '2.0.0  (major)', value: '2.0.0', icon: icons.bolt },
      { label: '1.1.0  (minor)', value: '1.1.0', icon: icons.upgrade },
      { label: '1.0.1  (patch)', value: '1.0.1', icon: icons.success },
    ]);
  });
});

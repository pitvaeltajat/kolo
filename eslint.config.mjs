import nextConfig from 'eslint-config-next';

const config = [
  {
    // ESP-IDF build output lives under devices/esp32*/build* and is git-ignored;
    // keep its generated files (e.g. CMake's compiler_depend.ts) out of lint.
    ignores: [
      'build/**',
      '.next/**',
      'devices/esp32-c3/build/**',
      'devices/esp32-c3/managed_components/**',
      'devices/esp32-c3/test/build-test/**',
    ],
  },
  ...nextConfig,
  {
    rules: {
      // These React Compiler diagnostics are not part of Kolo's legacy lint baseline.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/purity': 'off',
    },
  },
];

export default config;

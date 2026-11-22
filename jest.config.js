module.exports = {
    testEnvironment: 'jsdom',
    testEnvironmentOptions: {
        customExportConditions: ['node', 'node-addons'],
    },
    moduleFileExtensions: ['js', 'mjs', 'jsx', 'json', 'vue'],
    transform: {
        '^.+\\.vue$': '@vue/vue3-jest',
        '^.+\\.m?jsx?$': 'babel-jest',
    },
    moduleNameMapper: {
        '^@/(.*)$': '<rootDir>/src/$1',
        '\\.(css|less|scss|sass|styl|jpg|jpeg|png|gif|svg|webp|eot|otf|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$': '<rootDir>/tests/__mocks__/fileMock.js',
    },
    transformIgnorePatterns: [
        '/node_modules/(?!(ip-regex|vue-virtual-scroller|i18next-vue|i18next-conv|p-from-callback|gettext-parser)/)',
    ],
    collectCoverage: true,
    collectCoverageFrom: ['src/**/*.{js,jsx,vue}'],
    coverageDirectory: 'tests/coverage/',
    coverageReporters: ['html', 'text-summary'],
};

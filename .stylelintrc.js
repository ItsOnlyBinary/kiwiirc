const stylisticRules = {
    'color-hex-case': 'lower',
    'indentation': 4,
    'no-empty-first-line': null,
    'number-leading-zero': 'always',
    'property-case': 'lower',
    'string-quotes': 'single',
    'unit-case': 'lower',
};

const cssStylisticRules = Object.fromEntries(
    Object.entries(stylisticRules).map(([rule, value]) => [`@stylistic/${rule}`, value])
);

const scssStylisticRules = Object.fromEntries(
    Object.entries(stylisticRules).map(([rule, value]) => [`@stylistic/scss/${rule}`, value])
);

const disableCssStylisticRules = Object.fromEntries(
    Object.keys(stylisticRules).map((rule) => [`@stylistic/${rule}`, null])
);

const scssRules = {
    'scss/at-rule-no-unknown': [
        true,
        {
            ignoreAtRules: [
                'each',
                'else',
                'extends',
                'for',
                'function',
                'if',
                'ignores',
                'include',
                'media',
                'mixin',
                'return',
                'use',

                // Font Awesome 4
                'fa-font-path',
            ],
        },
    ],
    'scss/double-slash-comment-empty-line-before': null,
    'scss/double-slash-comment-whitespace-inside': null,
    'scss/no-global-function-names': null,
};

module.exports = {
    plugins: ['@stylistic/stylelint-plugin'],
    extends: [
        'stylelint-config-standard',
        'stylelint-config-recommended',
        'stylelint-config-recommended-vue',
        'stylelint-config-recommended-vue/scss',
    ],
    overrides: [
        {
            files: ['**/*.html', '**/*.htm'],
            customSyntax: 'postcss-html',
        },
        {
            files: ['**/*.vue'],
            customSyntax: 'postcss-html',
            rules: {
                ...scssRules,
                ...scssStylisticRules,
            },
        },
        {
            files: [
                '**/*.scss',
            ],
            extends: [
                'stylelint-config-standard-scss',
                'stylelint-config-recommended-scss',
                'stylelint-config-recess-order',
            ],
            rules: {
                ...scssRules,
                ...disableCssStylisticRules,
                ...scssStylisticRules,
            },
        },
        {
            files: [],
            customSyntax: 'postcss-html',
            extends: [
                'stylelint-config-recess-order',
            ],
        },
    ],
    rules: {
        'alpha-value-notation': null,
        'color-function-alias-notation': null,
        'color-function-notation': null,
        'declaration-block-no-redundant-longhand-properties': null,
        'declaration-no-important': true,
        'declaration-property-value-no-unknown': null, // breaks css round()
        'media-feature-range-notation': null,
        'no-descending-specificity': null,
        'no-invalid-position-declaration': null,
        'number-max-precision': null,
        'property-no-vendor-prefix': null,
        'selector-class-pattern': null,
        'shorthand-property-no-redundant-values': null,
        'value-keyword-case': [
            'lower',
            {
                ignoreFunctions: ['v-bind'],
            },
        ],

        ...cssStylisticRules,
    },
};

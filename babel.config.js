module.exports = {
    presets: [
        [
            '@babel/preset-env',
            {
                modules: false,
            },
            'kiwi-env',
        ],
    ],
    overrides: [
        {
            test: /[\\/]src[\\/]/,
            exclude: /[\\/]node_modules[\\/]/,
            presets: [
                [
                    '@babel/preset-env',
                    {
                        modules: 'commonjs',
                    },
                    'kiwi-env',
                ],
            ],
        },
    ],
};

const webpack = require('webpack');
const { merge } = require('webpack-merge');

const ESLintPlugin = require('eslint-webpack-plugin');
const ESLintFormatter = require('eslint-formatter-friendly');
const { VueLoaderPlugin } = require('vue-loader');
const CaseSensitivePathsPlugin = require('case-sensitive-paths-webpack-plugin');
const HTMLPlugin = require('html-webpack-plugin');
const CopyPlugin = require('copy-webpack-plugin');
const { DefinePlugin } = require('webpack');
const FriendlyErrorsWebpackPlugin = require('@nuxt/friendly-errors-webpack-plugin');

const ConvertLocalesPlugin = require('../plugins/webpack/convert-locales');
const ImportIconsPlugin = require('../plugins/webpack/import-icons');
const ThemeCompilerPlugin = require('../plugins/webpack/theme-compiler-plugin');

const utils = require('../utils');
const pkg = require('../../package.json');

const cssConfig = require('./css');

module.exports = (env, argv, config) => {
    const outputFileName = `static/js/[name]${!env.WEBPACK_SERVE ? '.[contenthash:8]' : ''}.js`;
    const commitHash = utils.getCommitHash();

    let sourceMap;
    if (config.mode === 'development') {
        sourceMap = env.WEBPACK_SERVE ? 'eval-source-map' : 'source-map';
    } else if (argv.srcmap) {
        sourceMap = 'source-map';
    }

    const baseConfig = merge(config, {
        context: process.cwd(),

        entry: {
            app: './src/main.js',
        },

        devtool: sourceMap,

        output: {
            path: utils.pathResolve('dist'),
            publicPath: '',
            filename: outputFileName,
            chunkFilename: outputFileName,
            crossOriginLoading: 'anonymous',
        },

        resolve: {
            alias: {
                '@': utils.pathResolve('src'),
                'vue': 'vue/dist/vue.esm-bundler.js',
            },
            fallback: {
                stream: require.resolve('stream-browserify'),
            },
            extensions: ['.js', '.jsx', '.vue', '.json'],
            symlinks: false,
        },

        resolveLoader: {
            modules: [
                utils.pathResolve('node_modules'),
                utils.pathResolve('build/plugins/webpack'),
            ],
        },

        performance: {
            maxEntrypointSize: 1.45 * utils.MiB,
            maxAssetSize: 850 * utils.KiB,
        },

        plugins: [
            new webpack.ProvidePlugin({
                Buffer: ['buffer', 'Buffer'],
            }),
            new ESLintPlugin({
                configType: 'flat',
                emitError: true,
                emitWarning: true,
                failOnError: false,
                extensions: ['.js', '.jsx', '.vue'],
                formatter: ESLintFormatter,
            }),
            new ImportIconsPlugin(),
            new ThemeCompilerPlugin(),
            new VueLoaderPlugin(),
            new CaseSensitivePathsPlugin(),
            new ConvertLocalesPlugin(),
            new HTMLPlugin({
                template: utils.pathResolve('index.html'),
                templateParameters: {
                    NODE_ENV: env.NODE_ENV,
                },
                minify: false,
                inject: true,
            }),
            new CopyPlugin({
                patterns: [
                    {
                        from: utils.pathResolve('static'),
                        to: utils.pathResolve('dist/static'),
                        toType: 'dir',
                        globOptions: {
                            ignore: [
                                '**/.DS_Store',
                                '**/index.html',
                                '**/config.local.json',
                                '**/config_*.local.json',
                                '**/locales/*.json',
                            ],
                        },
                        info: {
                            minimized: true,
                        },
                        noErrorOnMissing: true,
                    },
                ],
            }),
            new DefinePlugin({
                '__VERSION__': JSON.stringify(pkg.version),
                '__COMMITHASH__': JSON.stringify(commitHash),
                '__BUILD_INFO__': JSON.stringify({
                    date: (new Date()).toISOString(),
                    version: pkg.version,
                    commit: commitHash,
                }),

                // Vue 3 feature flags http://link.vuejs.org/feature-flags
                '__VUE_OPTIONS_API__': JSON.stringify(true),
                '__VUE_PROD_DEVTOOLS__': JSON.stringify(false),
                '__VUE_PROD_HYDRATION_MISMATCH_DETAILS__': JSON.stringify(false),

                'process.env': {},
            }),
            new FriendlyErrorsWebpackPlugin(),
        ],

        module: {
            rules: [
                {
                    test: /\.vue$/,
                    use: [
                        {
                            loader: 'vue-loader',
                            options: {
                                transformAssetUrls: {
                                    // Defaults
                                    video: ['src', 'poster'],
                                    source: 'src',
                                    img: 'src',
                                    image: ['xlink:href', 'href'],
                                    use: ['xlink:href', 'href'],

                                    // Object can be used for svg files
                                    object: 'data',
                                },
                                compilerOptions: {
                                    comments: false,
                                },
                            },
                        },
                    ],
                },

                {
                    test: /\.m?jsx?$/,
                    exclude: (file) => {
                        // always transpile js in vue files
                        if (/\.vue\.jsx?$/.test(file)) {
                            return false;
                        }
                        // transpile dependencies that ship modern syntax
                        if (/node_modules[\\/](irc-framework|isomorphic-textencoder)[\\/]/.test(file)) {
                            return false;
                        }
                        // Don't transpile other node_modules
                        return /node_modules/.test(file);
                    },
                    use: ['exports-loader', 'babel-loader'],
                },

                {
                    test: /\.html$/,
                    exclude: utils.pathResolve('index.html'),
                    use: ['html-loader'],
                },

                // images
                {
                    test: /\.(png|jpe?g|gif|webp)(\?.*)?$/,
                    type: 'asset',
                    generator: { filename: 'static/img/[name].[contenthash:8][ext][query]' },
                },

                // svg (local components)
                {
                    test: /\.(svg)(\?.*)?$/,
                    exclude: /node_modules/,
                    use: ['vue-loader', 'svg-loader'],
                },

                // svg (vendor assets)
                {
                    test: /\.(svg)(\?.*)?$/,
                    include: /node_modules/,
                    type: 'asset',
                    generator: { filename: 'static/img/[name].[contenthash:8][ext][query]' },
                },

                // media
                {
                    test: /\.(mp4|webm|ogg|mp3|wav|flac|aac)(\?.*)?$/,
                    type: 'asset',
                    generator: { filename: 'static/media/[name].[contenthash:8][ext][query]' },
                },

                // fonts
                {
                    test: /\.(woff2?|eot|ttf|otf)(\?.*)?$/i,
                    type: 'asset',
                    generator: { filename: 'static/fonts/[name].[contenthash:8][ext][query]' },
                },
            ],
        },
    });

    return cssConfig(env, argv, baseConfig);
};

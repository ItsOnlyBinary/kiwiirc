const path = require('path');

const { buildThemes } = require('../../../scripts/build-themes');

/**
 * Webpack plugin that compiles SCSS themes in src/styles/themes/ into
 * unminified static/themes/<name>/theme.css files before compilation.
 */
class ThemeCompilerPlugin {
    /**
     * @param {Object} [options={}]
     * @param {string} [options.rootDir]
     * @param {string} [options.themesDir]
     * @param {string} [options.tokensDir]
     * @param {string} [options.outDir]
     */
    constructor(options = {}) {
        this.options = options;
        this.lastResult = null;
    }

    /**
     * Resolve theme source, token, and output directories for the compiler context.
     * @param {Object} compiler
     * @returns {{ rootDir: string, themesDir: string, tokensDir: string, outDir: string }}
     */
    resolveDirs(compiler) {
        const rootDir = this.options.rootDir || compiler.context || process.cwd();
        return {
            rootDir,
            themesDir: this.options.themesDir || path.join(rootDir, 'src/styles/themes'),
            tokensDir: this.options.tokensDir || path.join(rootDir, 'src/styles/tokens'),
            outDir: this.options.outDir || path.join(rootDir, 'static/themes'),
        };
    }

    /**
     * Run the SCSS theme compiler and store the latest build result.
     * @param {Object} compiler
     * @returns {Promise<Object>}
     */
    async runBuild(compiler) {
        const { themesDir, tokensDir, outDir } = this.resolveDirs(compiler);
        this.lastResult = await buildThemes({
            themesDir,
            tokensDir,
            outDir,
        });
        return this.lastResult;
    }

    /**
     * Apply the plugin to the webpack compiler.
     * @param {Object} compiler
     */
    apply(compiler) {
        const pluginName = this.constructor.name;

        compiler.hooks.beforeRun.tapPromise(pluginName, async() => {
            await this.runBuild(compiler);
        });

        compiler.hooks.watchRun.tapPromise(pluginName, async() => {
            await this.runBuild(compiler);
        });

        compiler.hooks.afterCompile.tap(pluginName, (compilation) => {
            if (!this.lastResult) {
                return;
            }

            const { themesDir, tokensDir } = this.resolveDirs(compiler);
            compilation.contextDependencies.add(themesDir);
            compilation.contextDependencies.add(tokensDir);

            this.lastResult.sourceFiles.forEach((file) => {
                compilation.fileDependencies.add(file);
            });
        });
    }
}

module.exports = ThemeCompilerPlugin;

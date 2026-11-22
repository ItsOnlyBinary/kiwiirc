const path = require('path');
const webpack = require('webpack');

const { generateIconsRegistry } = require('../../icons/generate-icons');

/**
 * Webpack plugin that scans src/ for FontAwesome SVG icon usages and emits
 * src/res/generated/icons.js with per-icon deep imports before compilation.
 */
class ImportIconsPlugin {
    /**
     * @param {Object} [options={}]
     * @param {string} [options.rootDir]
     * @param {string} [options.outFile]
     * @param {string[]} [options.extraIcons]
     */
    constructor(options = {}) {
        this.options = options;
        this.lastResult = null;
    }

    /**
     * Run the icon scanner/generator and store the latest result.
     * @param {Object} compiler
     */
    runGeneration(compiler) {
        const rootDir = this.options.rootDir || compiler.context || process.cwd();
        this.lastResult = generateIconsRegistry({
            ...this.options,
            rootDir,
        });
    }

    /**
     * Apply the plugin to the webpack compiler.
     * @param {Object} compiler
     */
    apply(compiler) {
        const pluginName = this.constructor.name;

        compiler.hooks.beforeRun.tap(pluginName, () => {
            this.runGeneration(compiler);
        });

        compiler.hooks.watchRun.tap(pluginName, () => {
            this.runGeneration(compiler);
        });

        compiler.hooks.thisCompilation.tap(pluginName, (compilation) => {
            if (!this.lastResult || !this.lastResult.warnings.length) {
                return;
            }

            this.lastResult.warnings.forEach((warning) => {
                compilation.warnings.push(
                    new webpack.WebpackError(`[${pluginName}] ${warning.message}`)
                );
            });
        });

        compiler.hooks.afterCompile.tap(pluginName, (compilation) => {
            if (!this.lastResult) {
                return;
            }

            const rootDir = this.options.rootDir || compiler.context || process.cwd();
            compilation.contextDependencies.add(path.join(rootDir, 'src'));

            this.lastResult.scannedFiles.forEach((file) => {
                compilation.fileDependencies.add(file);
            });
        });
    }
}

module.exports = ImportIconsPlugin;

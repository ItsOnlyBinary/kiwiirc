import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import KiwiIcon from '@/components/utils/KiwiIcon.vue';
import {
    registerIcon,
    registerIcons,
    hasIcon,
    getIcon,
    listIcons,
    kiwiIcon,
    renderIconSvg,
    _resetRuntimeIcons
} from '@/helpers/Icons';
import Logger from '@/libs/Logger';
import { generateIconsRegistry } from '../../build/icons/generate-icons';

const currentDir = path.dirname(fileURLToPath(import.meta.url));

describe('KiwiIcon & Icon Registry', () => {
    afterEach(() => {
        _resetRuntimeIcons();
        vi.restoreAllMocks();
    });

    describe('built-in icon rendering & props', () => {
        it('renders a built-in FontAwesome icon as inline SVG', () => {
            expect(hasIcon('bell')).toBe(true);
            const wrapper = mount(KiwiIcon, {
                props: { name: 'bell' },
            });

            const svg = wrapper.find('svg');
            expect(svg.exists()).toBe(true);
            expect(svg.classes()).toContain('kiwi-icon');
            expect(svg.attributes('role')).toBe('img');
            expect(svg.attributes('aria-hidden')).toBe('true');
            expect(svg.attributes('aria-label')).toBeUndefined();
            expect(svg.attributes('focusable')).toBe('false');
            expect(svg.attributes('viewBox')).toMatch(/^0 0 \d+ \d+$/);

            const paths = svg.findAll('path');
            expect(paths.length).toBeGreaterThan(0);
            expect(paths[0].attributes('d')).toBeTruthy();
            expect(paths[0].attributes('fill')).toBe('currentColor');
        });

        it('applies spin, fixedWidth, and accessible label props', () => {
            const wrapper = mount(KiwiIcon, {
                props: {
                    name: 'gear',
                    spin: true,
                    fixedWidth: true,
                    label: 'Loading settings',
                },
            });

            const svg = wrapper.find('svg');
            expect(svg.classes()).toContain('kiwi-icon');
            expect(svg.classes()).toContain('kiwi-icon--spin');
            expect(svg.classes()).toContain('kiwi-icon--fw');
            expect(svg.attributes('aria-label')).toBe('Loading settings');
            expect(svg.attributes('aria-hidden')).toBeUndefined();
        });

        it('renders nothing for an unknown icon name', () => {
            const wrapper = mount(KiwiIcon, {
                props: { name: 'does-not-exist-anywhere' },
            });

            expect(wrapper.find('svg').exists()).toBe(false);
            expect(renderIconSvg('does-not-exist-anywhere')).toBe('');
        });

        it('renders inline SVG HTML via renderIconSvg for both built-in and plugin icons', () => {
            const builtinHtml = renderIconSvg('bell', 'kiwi-custom-class');
            expect(builtinHtml).toContain('<svg class="kiwi-icon kiwi-custom-class"');
            expect(builtinHtml).toContain('aria-hidden="true"');
            expect(builtinHtml).toContain('<path d="');

            registerIcon('myplugin:badge', {
                viewBox: '0 0 24 24',
                paths: ['M1 1h22v22H1z', 'M6 6h12v12H6z'],
            });
            const pluginHtml = renderIconSvg('myplugin:badge');
            expect(pluginHtml).toContain('viewBox="0 0 24 24"');
            expect(pluginHtml).toContain('M1 1h22v22H1z');
            expect(pluginHtml).toContain('M6 6h12v12H6z');
        });

        it('kiwiIcon returns its input name and listIcons includes built-in icons', () => {
            expect(kiwiIcon('bell')).toBe('bell');
            const icons = listIcons();
            expect(icons).toContain('bell');
            expect(icons).toContain('gear');
        });
    });

    describe('custom plugin icon shapes & reactivity', () => {
        it('supports { width, height, path } (single & multi-path)', () => {
            const res = registerIcon('myplugin:multi', {
                width: 24,
                height: 24,
                path: ['M0 0h10v10H0z', 'M12 12h10v10H12z'],
            });
            expect(res).toEqual({ registered: true, duplicate: false, name: 'myplugin:multi' });

            const wrapper = mount(KiwiIcon, {
                props: { name: 'myplugin:multi' },
            });
            const paths = wrapper.findAll('path');
            expect(paths).toHaveLength(2);
            expect(wrapper.find('svg').attributes('viewBox')).toBe('0 0 24 24');
        });

        it('supports FontAwesome { icon: [w, h, ligatures, unicode, path] } format', () => {
            const res = registerIcon('myplugin:fa-obj', {
                prefix: 'fas',
                iconName: 'custom',
                icon: [512, 512, [], 'f999', 'M10 10L500 500'],
            });
            expect(res.registered).toBe(true);

            const wrapper = mount(KiwiIcon, {
                props: { name: 'myplugin:fa-obj' },
            });
            expect(wrapper.find('svg').attributes('viewBox')).toBe('0 0 512 512');
            expect(wrapper.find('path').attributes('d')).toBe('M10 10L500 500');
        });

        it('supports { viewBox, body } and sanitizes unsafe markup', () => {
            registerIcon('myplugin:bell', {
                viewBox: '0 0 24 24',
                body: '<circle cx="12" cy="12" r="10" onclick="alert(1)" /><script>evil()</script>',
            });

            const wrapper = mount(KiwiIcon, {
                props: { name: 'myplugin:bell' },
            });
            const g = wrapper.find('g');
            expect(g.exists()).toBe(true);
            expect(g.html()).toContain('<circle');
            expect(g.html()).not.toContain('script');
            expect(g.html()).not.toContain('onclick');
        });

        it('reactively re-renders mounted <KiwiIcon> when an icon is registered late', async() => {
            const wrapper = mount(KiwiIcon, {
                props: { name: 'myplugin:late-icon' },
            });
            expect(wrapper.find('svg').exists()).toBe(false);

            registerIcon('myplugin:late-icon', {
                width: 16,
                height: 16,
                path: 'M2 2h12v12H2z',
            });
            await nextTick();

            expect(wrapper.find('svg').exists()).toBe(true);
            expect(wrapper.find('path').attributes('d')).toBe('M2 2h12v12H2z');
        });
    });

    describe('multi-plugin duplicate registration semantics', () => {
        it('treats identical duplicate registration as an idempotent no-op with zero warnings', () => {
            const warnSpy = vi.spyOn(Logger, 'error').mockImplementation(() => {});
            const def = { width: 24, height: 24, path: 'M0 0h24v24H0z' };

            const first = registerIcon('shared-icon', def);
            const second = registerIcon('shared-icon', {
                viewBox: '0 0 24 24',
                paths: ['M0 0h24v24H0z'],
            });

            expect(first).toEqual({ registered: true, duplicate: false, name: 'shared-icon' });
            expect(second).toEqual({ registered: false, duplicate: 'identical', name: 'shared-icon' });
            expect(warnSpy).not.toHaveBeenCalled();
        });

        it('keeps first definition and warns without throwing on conflicting duplicate registration', () => {
            const errorSpy = vi.spyOn(Logger, 'error').mockImplementation(() => {});

            registerIcon('conflict-icon', { width: 24, height: 24, path: 'M1 1h10v10H1z' });
            const second = registerIcon('conflict-icon', { width: 24, height: 24, path: 'M9 9h10v10H9z' });

            expect(second).toEqual({ registered: false, duplicate: 'conflict', name: 'conflict-icon' });
            expect(getIcon('conflict-icon').paths).toEqual(['M1 1h10v10H1z']);
            expect(errorSpy).toHaveBeenCalled();
        });

        it('warns and keeps built-in icon on conflicting registration unless overwrite: true', () => {
            const errorSpy = vi.spyOn(Logger, 'error').mockImplementation(() => {});
            const originalBell = getIcon('bell');

            const blocked = registerIcon('bell', { width: 24, height: 24, path: 'M0 0L24 24' });
            expect(blocked).toEqual({ registered: false, duplicate: 'conflict', name: 'bell' });
            expect(getIcon('bell')).toEqual(originalBell);
            expect(errorSpy).toHaveBeenCalled();

            const overwritten = registerIcon(
                'bell',
                { width: 24, height: 24, path: 'M0 0L24 24' },
                { overwrite: true }
            );
            expect(overwritten).toEqual({ registered: true, duplicate: 'overwritten', name: 'bell' });
            expect(getIcon('bell').paths).toEqual(['M0 0L24 24']);
        });

        it('batch-registers via registerIcons', () => {
            const results = registerIcons({
                'batch:one': { width: 16, height: 16, path: 'M1 1h14v14H1z' },
                'batch:two': { viewBox: '0 0 16 16', path: 'M2 2h12v12H2z' },
            });

            expect(results['batch:one'].registered).toBe(true);
            expect(results['batch:two'].registered).toBe(true);
            expect(hasIcon('batch:one')).toBe(true);
            expect(hasIcon('batch:two')).toBe(true);
        });
    });

    describe('build-time icon scanner (generateIconsRegistry)', () => {
        it('discovers static, dynamic ternary, template literal, regular:, helper, and comment icons and warns on missing', () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kiwi-icons-test-'));
            try {
                const srcDir = path.join(tmpDir, 'src');
                fs.mkdirSync(srcDir, { recursive: true });

                // Symlink node_modules so FA icon existence checks resolve
                fs.symlinkSync(
                    path.resolve(currentDir, '../../node_modules'),
                    path.join(tmpDir, 'node_modules'),
                    'dir'
                );

                fs.writeFileSync(
                    path.join(srcDir, 'Sample.vue'),
                    [
                        '<template>',
                        '    <KiwiIcon name="lock" />',
                        '    <kiwi-icon :name="tls ? \'lock-open\' : \'ban\'" />',
                        '    <KiwiIcon :name="`caret-${open ? \'up\' : \'down\'}`" />',
                        '    <KiwiIcon name="regular:face-smile" />',
                        '    <KiwiIcon name="myplugin:custom-badge" />',
                        '    <KiwiIcon name="totally-missing-icon-xyz" />',
                        '    <!-- svg-icons: regular:star, eye -->',
                        '</template>',
                        '<script>',
                        '// svg-icons: pencil',
                        '/* svg-icons: trash */',
                        'const a = kiwiIcon(\'plus\');',
                        'const b = renderIconSvg("arrow-up-right-from-square");',
                        '</script>',
                    ].join('\n'),
                    'utf8'
                );

                const outFile = path.join(srcDir, 'res/generated/icons.js');
                const result = generateIconsRegistry({
                    rootDir: tmpDir,
                    outFile,
                    extraIcons: [],
                });

                expect(result.written).toBe(true);
                expect(result.icons).toEqual([
                    'arrow-up-right-from-square',
                    'ban',
                    'caret-down',
                    'caret-up',
                    'eye',
                    'lock',
                    'lock-open',
                    'pencil',
                    'plus',
                    'regular:face-smile',
                    'regular:star',
                    'trash',
                ]);

                // Missing icon produces a warning and is NOT emitted
                expect(result.warnings).toHaveLength(1);
                expect(result.warnings[0].iconName).toBe('totally-missing-icon-xyz');
                expect(result.warnings[0].files).toContain('src/Sample.vue');

                const generated = fs.readFileSync(outFile, 'utf8');
                expect(generated).toContain('@fortawesome/free-solid-svg-icons/faLock');
                expect(generated).toContain('@fortawesome/free-regular-svg-icons/faFaceSmile');
                expect(generated).not.toContain('totally-missing-icon-xyz');
                expect(generated).not.toContain('myplugin:custom-badge');

                // Second run with no changes does not rewrite file (writeIfChanged)
                const second = generateIconsRegistry({
                    rootDir: tmpDir,
                    outFile,
                    extraIcons: [],
                });
                expect(second.written).toBe(false);
            } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true });
            }
        });
    });
});

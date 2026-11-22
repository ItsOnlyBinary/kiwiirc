import { createApp, isReactive, isShallow, nextTick, reactive } from 'vue';
import { mount } from '@vue/test-utils';
import GlobalApi from '@/libs/GlobalApi';
import state from '@/libs/state';
import * as Misc from '@/helpers/Misc';
import PluginWrapper from '@/components/utils/PluginWrapper';

const rawElement = {
    mounted(el, binding) {
        if (binding.value.nodeName) {
            el.appendChild(binding.value);
        } else if (binding.value.el) {
            let rawEl = binding.value.el;
            el.appendChild(rawEl);

            if (binding.value.data) {
                Object.keys(binding.value.data).forEach((key) => {
                    rawEl.dataset[key] = binding.value.data[key];
                });
            }

            if (binding.value.props) {
                Object.keys(binding.value.props).forEach((key) => {
                    rawEl[key] = binding.value.props[key];
                });
            }
        }
    },
};

describe('GlobalApi, VueCompat, Misc.makePluginObject, and PluginWrapper', () => {
    const origVersion = global.__VERSION__;
    const origCommitHash = global.__COMMITHASH__;
    let origKiwiExports;
    let warnSpy;

    beforeAll(() => {
        global.__VERSION__ = '1.7.1';
        global.__COMMITHASH__ = 'test-commit';
    });

    afterAll(() => {
        global.__VERSION__ = origVersion;
        global.__COMMITHASH__ = origCommitHash;
    });

    beforeEach(() => {
        origKiwiExports = window._kiwi_exports;
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        warnSpy.mockRestore();
        window._kiwi_exports = origKiwiExports;
        delete window.kiwi_deprecations_vueEl;
        expect(vueWarns).toEqual([]);
    });

    it('reactively renders plugins added to api.controlInputPlugins after mount and initializes all 12 plugin arrays as shallowReactive', async() => {
        const api = new GlobalApi();
        const pluginArrays = [
            api.controlInputPlugins,
            api.stateBrowserPlugins,
            api.channelHeaderPlugins,
            api.queryHeaderPlugins,
            api.sideBarPlugins,
            api.userboxButtonPlugins,
            api.userboxInfoPlugins,
            api.userboxWhoisPlugins,
            api.appSettingsPlugins,
            api.serverViewPlugins,
            api.aboutBufferPlugins,
            api.messageInfoPlugins,
        ];

        pluginArrays.forEach((arr) => {
            expect(isReactive(arr)).toBe(true);
            expect(isShallow(arr)).toBe(true);
        });

        const Host = {
            template: '<div><component :is="p.component" v-for="p in plugins" :key="p.id" /></div>',
            computed: {
                plugins() {
                    return api.controlInputPlugins;
                },
            },
        };

        const wrapper = mount(Host);
        expect(wrapper.findAll('span.p')).toHaveLength(0);

        api.addUi('input', { template: '<span class="p" />' });
        await nextTick();

        expect(wrapper.findAll('span.p')).toHaveLength(1);
        expect(isReactive(api.controlInputPlugins[0])).toBe(false);
        expect(isReactive(api.controlInputPlugins[0].component)).toBe(false);
    });

    it('produces a markRaw component from Misc.makePluginObject for component objects', () => {
        const plugin = Misc.makePluginObject(1, { template: '<div />' });

        expect(plugin.id).toBe(1);
        expect(isReactive(reactive({ c: plugin.component }).c)).toBe(false);
    });

    it('wraps DOM Elements with PluginWrapper, mounts with v-rawElement, attaches el.kiwi, and forwards static class', () => {
        const button = document.createElement('button');
        button.textContent = 'Plugin Button';

        const plugin = Misc.makePluginObject(2, button, { props: { foo: 'bar' } });

        expect(plugin.component).toBe(PluginWrapper);
        expect(isReactive(reactive({ c: plugin.component }).c)).toBe(false);
        expect(plugin.props.pluginElement).toBe(button);
        expect(plugin.props.foo).toBe('bar');

        const Host = {
            template: '<component :is="plugin.component" :plugin-props="{ foo: \'bar\' }" v-bind="plugin.props" class="kiwi-plugin-static-class" />',
            data() {
                return { plugin };
            },
        };

        const wrapper = mount(Host, {
            global: {
                directives: {
                    rawElement,
                },
            },
        });

        expect(wrapper.element.tagName).toBe('DIV');
        expect(wrapper.classes()).toContain('kiwi-plugin-static-class');
        expect(wrapper.element.contains(button)).toBe(true);
        expect(button.kiwi).toEqual({ foo: 'bar' });
    });

    it('warns once when a Vue-mounted element (__vueParentComponent) is passed to Misc.makePluginObject', () => {
        const el1 = document.createElement('div');
        el1.__vueParentComponent = {};
        Misc.makePluginObject(10, el1);

        const el2 = document.createElement('div');
        el2.__vueParentComponent = {};
        Misc.makePluginObject(11, el2);

        expect(warnSpy).toHaveBeenCalledTimes(1);
        expect(warnSpy.mock.calls[0][0]).toContain('deprecated component.$el');
    });

    it('provides working Vue 2 compat shims on api.Vue and flushes queued registrations on api.setApp(app)', () => {
        const api = new GlobalApi();

        const extended = api.Vue.extend({ name: 'TestPlugin', template: '<p>test</p>' });
        expect(extended.name).toBe('TestPlugin');
        expect(isReactive(reactive({ c: extended }).c)).toBe(false);

        const obs = api.Vue.observable({ a: 1, items: ['first', 'second'] });
        expect(isReactive(obs)).toBe(true);

        const nestedVal = api.Vue.set(obs, 'nested', { count: 1 });
        expect(obs.nested).toEqual({ count: 1 });
        expect(isReactive(nestedVal)).toBe(true);

        expect(api.Vue.set(obs, 'b', 2)).toBe(2);
        expect(obs.b).toBe(2);

        api.Vue.delete(obs, 'b');
        expect('b' in obs).toBe(false);

        api.Vue.delete(obs.items, 0);
        expect(obs.items).toEqual(['second']);

        const preComp = { name: 'PreComp', template: '<span />' };
        const postComp = { name: 'PostComp', template: '<em />' };
        const preDir = { mounted() {} };
        const preMixin = { created() {} };
        const prePlugin = { install: jest.fn() };

        api.Vue.component('ext-comp', preComp);
        api.Vue.directive('ext-dir', preDir);
        api.Vue.mixin(preMixin);
        api.Vue.use(prePlugin, { option: true });

        const app = createApp({ template: '<div />' });
        const mixinSpy = jest.spyOn(app, 'mixin');
        expect(app.component('ext-comp')).toBeUndefined();

        api.setApp(app);

        expect(app.component('ext-comp')).toBe(preComp);
        expect(api.Vue.component('ext-comp')).toBe(preComp);
        expect(app.directive('ext-dir')).toBe(preDir);
        expect(mixinSpy).toHaveBeenCalledWith(preMixin);
        expect(prePlugin.install).toHaveBeenCalledTimes(1);
        expect(prePlugin.install).toHaveBeenCalledWith(app, { option: true });

        const postDir = { mounted() {} };
        const postMixin = { mounted() {} };
        const postPlugin = { install: jest.fn() };

        api.Vue.component('ext-comp-after', postComp);
        api.Vue.directive('ext-dir-after', postDir);
        api.Vue.mixin(postMixin);
        api.Vue.use(postPlugin, { after: true });

        expect(app.component('ext-comp-after')).toBe(postComp);
        expect(api.Vue.component('ext-comp-after')).toBe(postComp);
        expect(app.directive('ext-dir-after')).toBe(postDir);
        expect(mixinSpy).toHaveBeenCalledWith(postMixin);
        expect(postPlugin.install).toHaveBeenCalledWith(app, { after: true });
    });

    it('bridges state.$emit to api.on(event) and api.on("all"), and api.emit to state.$on without recursion', () => {
        const api = new GlobalApi();
        const s = state.create();
        api.setState(s);

        const onFoo = jest.fn();
        const onAll = jest.fn();
        const onStateBar = jest.fn();
        const onApiBar = jest.fn();

        api.on('foo', onFoo);
        api.on('all', onAll);
        s.$on('bar', onStateBar);
        api.on('bar', onApiBar);

        s.$emit('foo', 1);
        expect(onFoo).toHaveBeenCalledTimes(1);
        expect(onFoo).toHaveBeenCalledWith(1);
        expect(onAll).toHaveBeenCalledTimes(1);
        expect(onAll).toHaveBeenCalledWith('foo', 1);

        api.emit('bar', 2);
        expect(onStateBar).toHaveBeenCalledTimes(1);
        expect(onStateBar).toHaveBeenCalledWith(2);
        expect(onApiBar).toHaveBeenCalledTimes(1);
        expect(onApiBar).toHaveBeenCalledWith(2);
        expect(onAll).toHaveBeenCalledTimes(1);
    });

    it('mutates exported CommonJS module object in-place via api.replaceModule while preserving references', () => {
        const originalExport = {
            oldProp: 'old',
            fn() {
                return 'original';
            },
        };
        window._kiwi_exports = {
            helpers: {
                TestMod: originalExport,
            },
        };

        const api = new GlobalApi();
        const modRef = api.require('helpers/TestMod');
        expect(modRef).toBe(originalExport);

        api.replaceModule('helpers/TestMod', {
            newProp: 'new',
            fn() {
                return 'replaced';
            },
        });

        expect(api.require('helpers/TestMod')).toBe(originalExport);
        expect(originalExport.oldProp).toBeUndefined();
        expect(originalExport.newProp).toBe('new');
        expect(originalExport.fn()).toBe('replaced');
    });
});

import fs from 'fs';
import path from 'path';
import { Comment, Fragment, Text, createVNode, isProxy, markRaw, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import EventEmitter from 'eventemitter3';
import i18next from 'i18next';
import I18NextVue from 'i18next-vue';
import ConvertLocalesPlugin from '@/../build/webpack/convert-locales';
import { hasRenderedSlot } from '@/helpers/SlotUtils';
import state from '@/libs/state';
import {
    rawElementDirective,
    focusDirective,
    resizeObserverDirective
} from '@/libs/Directives';
import {
    listenerMixin,
    timerMixin
} from '@/libs/GlobalMixins';
import StartupError from '@/components/StartupError.vue';
import TabbedView, { TabbedTab } from '@/components/utils/TabbedView.vue';
import TabbedTabDirect from '@/components/utils/TabbedTab.vue';
import TransitionExpand from '@/components/utils/TransitionExpand.vue';
import InputText from '@/components/utils/InputText.vue';
import IrcInput from '@/components/utils/IrcInput.vue';
import InputPrompt from '@/components/utils/InputPrompt.vue';
import InputConfirm from '@/components/utils/InputConfirm.vue';

describe('Global Utility Components (Vue 3)', () => {
    let warnSpy;
    let mountedWrappers;
    let origExecCommand;

    function trackMount(component, options = {}) {
        const wrapper = mount(component, options);
        mountedWrappers.push(wrapper);
        return wrapper;
    }

    beforeEach(() => {
        mountedWrappers = [];
        origExecCommand = document.execCommand;
        document.execCommand = jest.fn();
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(async() => {
        mountedWrappers.forEach((wrapper) => {
            wrapper.unmount();
        });
        await nextTick();
        document.execCommand = origExecCommand;

        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        warnSpy.mockRestore();
        expect(vueWarns).toEqual([]);
    });

    describe('SlotUtils.hasRenderedSlot', () => {
        it('detects empty, comment-only, whitespace-only, fragment, and rendered VNodes', () => {
            expect(hasRenderedSlot(undefined)).toBe(false);
            expect(hasRenderedSlot(null)).toBe(false);
            expect(hasRenderedSlot(() => null)).toBe(false);
            expect(hasRenderedSlot(() => [])).toBe(false);
            expect(hasRenderedSlot(() => [createVNode(Comment, null, 'v-if')])).toBe(false);
            expect(hasRenderedSlot(() => [createVNode(Text, null, '   \n\t  ')])).toBe(false);
            expect(hasRenderedSlot(() => [
                createVNode(Fragment, null, [
                    createVNode(Comment, null, 'v-if'),
                    createVNode(Text, null, ' '),
                    createVNode(Fragment, null, [createVNode(Comment, null, 'nested')]),
                ]),
            ])).toBe(false);

            expect(hasRenderedSlot(() => [createVNode(Text, null, 'hello')])).toBe(true);
            expect(hasRenderedSlot(() => [createVNode('div', null, 'hi')])).toBe(true);
            expect(hasRenderedSlot(() => [
                createVNode(Fragment, null, [
                    createVNode(Comment, null, 'v-if'),
                    createVNode('span', null, 'visible'),
                ]),
            ])).toBe(true);
        });
    });

    describe('TabbedView & TabbedTab', () => {
        it('exports TabbedTab as named export matching TabbedTab.vue', () => {
            expect(TabbedTab).toBe(TabbedTabDirect);
        });

        it('renders tab headers from child slots without $children and activates focused tab without premature child created emits', async() => {
            let childCreatedEmits = 0;
            const onChanged = jest.fn();
            const onUpdate = jest.fn();

            const Host = {
                components: { TabbedView, TabbedTab },
                data() {
                    return {
                        mountedDone: false,
                    };
                },
                mounted() {
                    this.mountedDone = true;
                },
                methods: {
                    handleChanged(val) {
                        if (!this.$refs.tabs) {
                            childCreatedEmits++;
                        }
                        onChanged(val);
                    },
                    handleUpdate(val) {
                        if (!this.$refs.tabs) {
                            childCreatedEmits++;
                        }
                        onUpdate(val);
                    },
                },
                template: `
                    <tabbed-view ref="tabs" @changed="handleChanged" @update:modelValue="handleUpdate">
                        <tabbed-tab header="General" :focus="true" name="general">
                            <p class="panel-general">General content</p>
                        </tabbed-tab>
                        <tabbed-tab header="Settings" name="settings">
                            <p class="panel-settings">Settings content</p>
                        </tabbed-tab>
                    </tabbed-view>
                `,
            };

            const wrapper = trackMount(Host);
            await nextTick();
            const headers = wrapper.findAll('.u-tabbed-view-tab');

            expect(headers).toHaveLength(2);
            expect(headers.map((h) => h.text())).toEqual(['General', 'Settings']);
            expect(headers[0].classes()).toContain('u-tabbed-view-tab--active');
            expect(headers[1].classes()).not.toContain('u-tabbed-view-tab--active');
            expect(wrapper.find('.panel-general').exists()).toBe(true);
            expect(wrapper.find('.panel-settings').exists()).toBe(false);
            expect(childCreatedEmits).toBe(0);
            expect(wrapper.vm.$refs.tabs.getActive().name).toBe('general');

            // Unmounting TabbedView should not spuriously emit changed/update:modelValue
            onChanged.mockClear();
            onUpdate.mockClear();
            wrapper.unmount();
            await nextTick();
            expect(onChanged).not.toHaveBeenCalled();
            expect(onUpdate).not.toHaveBeenCalled();
        });

        it('clicking a tab activates it, deactivates siblings, and emits changed + update:modelValue', async() => {
            const onChanged = jest.fn();
            const onUpdate = jest.fn();

            const Host = {
                components: { TabbedView, TabbedTab },
                methods: { onChanged, onUpdate },
                template: `
                    <tabbed-view @changed="onChanged" @update:modelValue="onUpdate">
                        <tabbed-tab header="General" :focus="true" name="general">
                            <span class="c-general">G</span>
                        </tabbed-tab>
                        <tabbed-tab header="Settings" name="settings">
                            <span class="c-settings">S</span>
                        </tabbed-tab>
                    </tabbed-view>
                `,
            };

            const wrapper = trackMount(Host);
            await nextTick();
            onChanged.mockClear();
            onUpdate.mockClear();

            const headers = wrapper.findAll('.u-tabbed-view-tab');
            await headers[1].trigger('click');

            expect(headers[0].classes()).not.toContain('u-tabbed-view-tab--active');
            expect(headers[1].classes()).toContain('u-tabbed-view-tab--active');
            expect(wrapper.find('.c-general').exists()).toBe(false);
            expect(wrapper.find('.c-settings').exists()).toBe(true);
            expect(onChanged).toHaveBeenCalledTimes(1);
            expect(onChanged).toHaveBeenCalledWith('settings');
            expect(onUpdate).toHaveBeenCalledTimes(1);
            expect(onUpdate).toHaveBeenCalledWith('settings');
        });

        it('syncs initial and reactive v-model changes (CustomServer connection.type case)', async() => {
            const onChanged = jest.fn();
            const Host = {
                components: { TabbedView, TabbedTab },
                data() {
                    return {
                        connection: { type: 'bnc' },
                    };
                },
                methods: { onChanged },
                template: `
                    <tabbed-view ref="tabs" v-model="connection.type" @changed="onChanged">
                        <tabbed-tab header="Network" name="irc">
                            <span class="panel-irc">IRC</span>
                        </tabbed-tab>
                        <tabbed-tab header="Bouncer" name="bnc">
                            <span class="panel-bnc">BNC</span>
                        </tabbed-tab>
                    </tabbed-view>
                `,
            };

            const wrapper = trackMount(Host);
            await nextTick();
            expect(wrapper.find('.panel-bnc').exists()).toBe(true);
            expect(wrapper.find('.panel-irc').exists()).toBe(false);

            // Reactive parent update -> switches active tab
            wrapper.vm.connection.type = 'irc';
            await nextTick();
            expect(wrapper.find('.panel-irc').exists()).toBe(true);
            expect(wrapper.find('.panel-bnc').exists()).toBe(false);

            // Clicking tab -> updates parent v-model and emits changed once (no watcher echo)
            onChanged.mockClear();
            await wrapper.findAll('.u-tabbed-view-tab')[1].trigger('click');
            await nextTick();
            expect(wrapper.vm.connection.type).toBe('bnc');
            expect(wrapper.find('.panel-bnc').exists()).toBe(true);
            expect(onChanged).toHaveBeenCalledTimes(1);
            expect(onChanged).toHaveBeenCalledWith('bnc');
        });

        it('supports setActiveByName, dynamic v-for add/remove without a++, DOM order preservation, and active tab removal fallback', async() => {
            const Host = {
                components: { TabbedView, TabbedTab },
                data() {
                    return {
                        showMiddle: false,
                        dynamicTabs: [
                            { id: 'p1', header: 'Plugin 1', name: 'plugin-1' },
                        ],
                    };
                },
                template: `
                    <tabbed-view ref="tabs">
                        <tabbed-tab header="Messages" :focus="true" name="messages">
                            <span class="p-messages">M</span>
                        </tabbed-tab>
                        <tabbed-tab v-if="showMiddle" header="Settings" name="settings">
                            <span class="p-settings">S</span>
                        </tabbed-tab>
                        <tabbed-tab
                            v-for="item in dynamicTabs"
                            :key="item.id"
                            :header="item.header"
                            :name="item.name"
                        >
                            <span :class="'p-' + item.name">{{ item.header }}</span>
                        </tabbed-tab>
                    </tabbed-view>
                `,
            };

            const wrapper = trackMount(Host);
            await nextTick();
            expect(wrapper.findAll('.u-tabbed-view-tab').map((h) => h.text())).toEqual([
                'Messages',
                'Plugin 1',
            ]);

            // Insert middle tab dynamically -> must preserve DOM/slot order
            wrapper.vm.showMiddle = true;
            await nextTick();
            await nextTick();
            expect(wrapper.findAll('.u-tabbed-view-tab').map((h) => h.text())).toEqual([
                'Messages',
                'Settings',
                'Plugin 1',
            ]);

            // setActiveByName('settings')
            wrapper.vm.$refs.tabs.setActiveByName('settings');
            await nextTick();
            expect(wrapper.vm.$refs.tabs.getActive().name).toBe('settings');
            expect(wrapper.find('.p-settings').exists()).toBe(true);

            // Add another v-for tab without touching a++
            wrapper.vm.dynamicTabs.push({ id: 'p2', header: 'Plugin 2', name: 'plugin-2' });
            await nextTick();
            expect(wrapper.findAll('.u-tabbed-view-tab').map((h) => h.text())).toEqual([
                'Messages',
                'Settings',
                'Plugin 1',
                'Plugin 2',
            ]);

            // Activate Plugin 2, then remove it -> gracefully falls back to focused tab
            wrapper.vm.$refs.tabs.setActiveByName('plugin-2');
            await nextTick();
            expect(wrapper.vm.$refs.tabs.getActive().name).toBe('plugin-2');

            wrapper.vm.dynamicTabs.pop();
            await nextTick();
            expect(wrapper.findAll('.u-tabbed-view-tab').map((h) => h.text())).toEqual([
                'Messages',
                'Settings',
                'Plugin 1',
            ]);
            expect(wrapper.vm.$refs.tabs.getActive()).not.toBeNull();
            expect(wrapper.vm.$refs.tabs.getActive().name).toBe('messages');
        });
    });

    describe('TransitionExpand', () => {
        it('does not render inner wrapper when single v-if slot is false and renders when true', async() => {
            const Host = {
                components: { TransitionExpand },
                data() {
                    return { show: false };
                },
                template: `
                    <transition-expand>
                        <div v-if="show" class="expanded-child">Hi</div>
                    </transition-expand>
                `,
            };

            const wrapper = trackMount(Host);
            expect(wrapper.find('div').exists()).toBe(false);

            wrapper.vm.show = true;
            await nextTick();
            expect(wrapper.find('div').exists()).toBe(true);
            expect(wrapper.find('.expanded-child').text()).toBe('Hi');

            wrapper.vm.show = false;
            await nextTick();
            expect(wrapper.find('.expanded-child').exists()).toBe(false);
        });

        it('keeps collapsed for two sibling v-if divs when both are false and expands when either is true (StateBrowserNetwork case)', async() => {
            const Host = {
                components: { TransitionExpand },
                data() {
                    return {
                        showFilter: false,
                        showAdd: false,
                    };
                },
                template: `
                    <transition-expand>
                        <div v-if="showFilter" class="filter-box">Filter</div>
                        <div v-if="showAdd" class="add-box">Add</div>
                    </transition-expand>
                `,
            };

            const wrapper = trackMount(Host);
            expect(wrapper.find('div').exists()).toBe(false);

            wrapper.vm.showAdd = true;
            await nextTick();
            expect(wrapper.find('div').exists()).toBe(true);
            expect(wrapper.find('.add-box').exists()).toBe(true);
            expect(wrapper.find('.filter-box').exists()).toBe(false);

            wrapper.vm.showAdd = false;
            wrapper.vm.showFilter = true;
            await nextTick();
            expect(wrapper.find('.filter-box').exists()).toBe(true);
            expect(wrapper.find('.add-box').exists()).toBe(false);

            wrapper.vm.showFilter = false;
            await nextTick();
            expect(wrapper.find('div').exists()).toBe(false);
        });
    });

    describe('InputText', () => {
        it('supports v-model via modelValue + update:modelValue for text, password, number, and textarea', async() => {
            const Host = {
                components: { InputText },
                data() {
                    return {
                        textVal: 'hello',
                        passVal: 'secret',
                        numVal: 42,
                        areaVal: 'multi\nline',
                    };
                },
                template: `
                    <div>
                        <input-text v-model="textVal" label="Text" class="f-text" />
                        <input-text v-model="passVal" label="Pass" type="password" :show-plain-text="true" class="f-pass" />
                        <input-text v-model="numVal" label="Num" type="number" class="f-num" />
                        <input-text v-model="areaVal" label="Area" type="textarea" class="f-area" />
                    </div>
                `,
            };

            const wrapper = trackMount(Host);

            const textInput = wrapper.find('.f-text input');
            expect(textInput.element.value).toBe('hello');
            await textInput.setValue('world');
            expect(wrapper.vm.textVal).toBe('world');

            const passInput = wrapper.find('.f-pass input');
            expect(passInput.attributes('type')).toBe('password');
            await passInput.setValue('hunter2');
            expect(wrapper.vm.passVal).toBe('hunter2');
            await wrapper.find('.f-pass .u-input-text-plaintext').trigger('click');
            expect(passInput.attributes('type')).toBe('text');

            const numInput = wrapper.find('.f-num input');
            expect(numInput.element.value).toBe('42');
            await numInput.setValue('99');
            expect(wrapper.vm.numVal).toBe(99);

            const areaInput = wrapper.find('.f-area textarea');
            expect(areaInput.element.value).toBe('multi\nline');
            await areaInput.setValue('updated');
            expect(wrapper.vm.areaVal).toBe('updated');
        });

        it('invokes parent @paste and @keypress handlers exactly once without double-firing', async() => {
            const onPaste = jest.fn();
            const onKeypress = jest.fn();

            const Host = {
                components: { InputText },
                data() {
                    return { val: '' };
                },
                methods: { onPaste, onKeypress },
                template: '<input-text v-model="val" @paste="onPaste" @keypress="onKeypress" />',
            };

            const wrapper = trackMount(Host);
            const input = wrapper.find('input');

            await input.trigger('paste');
            await input.trigger('keypress');

            expect(onPaste).toHaveBeenCalledTimes(1);
            expect(onKeypress).toHaveBeenCalledTimes(1);
        });

        it('does not render .u-input-text-c for conditional v-if=false slot and renders when true', async() => {
            const Host = {
                components: { InputText },
                data() {
                    return {
                        val: '',
                        showAddon: false,
                    };
                },
                template: `
                    <input-text v-model="val">
                        <span v-if="showAddon" class="addon">Addon</span>
                    </input-text>
                `,
            };

            const wrapper = trackMount(Host);
            expect(wrapper.find('.u-input-text-c').exists()).toBe(false);

            wrapper.vm.showAddon = true;
            await nextTick();
            expect(wrapper.find('.u-input-text-c').exists()).toBe(true);
            expect(wrapper.find('.addon').text()).toBe('Addon');
        });
    });

    describe('IrcInput', () => {
        it('keeps current_el as a raw DOM Node (not a Vue Proxy) so focus() and setCurrentWord() succeed', () => {
            const wrapper = trackMount(IrcInput, {
                props: { placeholder: 'Send a message' },
                attachTo: document.body,
            });

            wrapper.vm.reset('hi there');
            expect(wrapper.vm.current_el).toBeInstanceOf(Node);
            expect(isProxy(wrapper.vm.current_el)).toBe(false);

            expect(() => wrapper.vm.focus()).not.toThrow();

            const textNode = wrapper.vm.$refs.editor.firstChild;
            wrapper.vm.current_el = textNode;
            wrapper.vm.current_el_pos = 2;
            expect(isProxy(wrapper.vm.current_el)).toBe(false);

            expect(() => wrapper.vm.setCurrentWord('hello')).not.toThrow();
            expect(wrapper.vm.$refs.editor.textContent).toBe('hello there');
            expect(isProxy(wrapper.vm.current_el)).toBe(false);

            // setValue updates editor innerHTML without warning about undeclared this.value
            wrapper.vm.setValue('<b>bold</b>');
            expect(wrapper.vm.getValue()).toBe('<b>bold</b>');
        });

        it('invokes parent keydown, keyup, click, and input handlers once and emits string (never InputEvent) for @input', async() => {
            const onKeydown = jest.fn();
            const onKeyup = jest.fn();
            const onClick = jest.fn();
            const onInput = jest.fn();

            const Host = {
                components: { IrcInput },
                methods: { onKeydown, onKeyup, onClick, onInput },
                template: `
                    <irc-input
                        ref="irc"
                        @keydown="onKeydown"
                        @keyup="onKeyup"
                        @click="onClick"
                        @input="onInput"
                    />
                `,
            };

            const wrapper = trackMount(Host, { attachTo: document.body });
            const editorWrapper = wrapper.find('.kiwi-ircinput-editor');
            const editorEl = editorWrapper.element;

            // Focus editor and set a selection range so updateValueProps() runs
            editorEl.focus();
            editorEl.innerHTML = 'hello world';
            wrapper.vm.$refs.irc.focus();

            await editorWrapper.trigger('keydown');
            await editorWrapper.trigger('keyup');
            await editorWrapper.trigger('click');
            await editorWrapper.trigger('input');

            expect(onKeydown).toHaveBeenCalledTimes(1);
            expect(onKeyup).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledTimes(1);
            expect(onInput).toHaveBeenCalledTimes(1);
            expect(typeof onInput.mock.calls[0][0]).toBe('string');
            expect(onInput.mock.calls[0][0]).toBe('hello world');
            expect(onInput.mock.calls[0][0]).not.toBeInstanceOf(Event);
        });
    });

    describe('InputPrompt', () => {
        const globalMocks = {
            mocks: {
                $t: (key) => key,
            },
        };

        it('submits form invoking parent @submit exactly once with (valueString, doneWaitingFn) and never SubmitEvent', async() => {
            const onSubmit = jest.fn();

            const Host = {
                components: { InputPrompt },
                methods: { onSubmit },
                template: '<input-prompt label="New nick" @submit="onSubmit" />',
            };

            const wrapper = trackMount(Host, { global: globalMocks });

            // Empty slot starts in 'prompt' state
            const input = wrapper.find('input');
            expect(input.exists()).toBe(true);

            await input.setValue('alice');
            await wrapper.find('form').trigger('submit');

            expect(onSubmit).toHaveBeenCalledTimes(1);
            const [submittedVal, doneWaiting] = onSubmit.mock.calls[0];
            expect(submittedVal).toBe('alice');
            expect(submittedVal).not.toBeInstanceOf(Event);
            expect(typeof doneWaiting).toBe('function');

            // Waiting spinner active until doneWaiting() is invoked
            expect(wrapper.find('.u-input-prompt-waiting').exists()).toBe(true);
            doneWaiting();
            await nextTick();
            expect(wrapper.find('.u-input-prompt-waiting').exists()).toBe(false);
        });

        it('starts in prompt state for false v-if slot and pre state for truthy slot (MessageInfo case)', async() => {
            const FalseSlotHost = {
                components: { InputPrompt },
                data() {
                    return { showTrigger: false };
                },
                template: `
                    <input-prompt label="Reason">
                        <a v-if="showTrigger" class="trigger">Kick</a>
                    </input-prompt>
                `,
            };

            const falseWrapper = trackMount(FalseSlotHost, { global: globalMocks });
            expect(falseWrapper.find('form').exists()).toBe(true);

            const onCancel = jest.fn();
            const TruthySlotHost = {
                components: { InputPrompt },
                data() {
                    return { showTrigger: true };
                },
                methods: { onCancel },
                template: `
                    <input-prompt label="Reason" @cancel="onCancel">
                        <a v-if="showTrigger" class="trigger">Kick</a>
                    </input-prompt>
                `,
            };

            const truthyWrapper = trackMount(TruthySlotHost, { global: globalMocks });
            expect(truthyWrapper.find('form').exists()).toBe(false);
            expect(truthyWrapper.find('.trigger').exists()).toBe(true);

            await truthyWrapper.find('.trigger').trigger('click');
            expect(truthyWrapper.find('form').exists()).toBe(true);

            await truthyWrapper.find('.u-button-warning').trigger('click');
            expect(onCancel).toHaveBeenCalledTimes(1);
            expect(truthyWrapper.find('form').exists()).toBe(false);
        });
    });

    describe('InputConfirm', () => {
        const globalMocks = {
            mocks: {
                $t: (key) => key,
            },
        };

        it('emits ok and submit(true) once on Yes, cancel and submit(false) once on No, and handles empty / false-v-if / truthy slots', async() => {
            const onOk = jest.fn();
            const onCancel = jest.fn();
            const onSubmit = jest.fn();

            const EmptyHost = {
                components: { InputConfirm },
                methods: { onOk, onCancel, onSubmit },
                template: '<input-confirm label="Sure?" @ok="onOk" @cancel="onCancel" @submit="onSubmit" />',
            };

            const emptyWrapper = trackMount(EmptyHost, { global: globalMocks });
            // Empty slot starts in 'prompt' state
            const buttons = emptyWrapper.findAll('a.u-button');
            expect(buttons).toHaveLength(2);
            expect(buttons[0].text()).toBe('yes');
            expect(buttons[1].text()).toBe('no');

            await buttons[0].trigger('click');
            expect(onOk).toHaveBeenCalledTimes(1);
            expect(onCancel).toHaveBeenCalledTimes(0);
            expect(onSubmit).toHaveBeenCalledTimes(1);
            expect(onSubmit).toHaveBeenCalledWith(true);

            // False v-if slot also starts in 'prompt' state
            const FalseSlotHost = {
                components: { InputConfirm },
                data() {
                    return { showTrigger: false };
                },
                methods: { onCancel, onSubmit },
                template: `
                    <input-confirm label="Close?" @cancel="onCancel" @submit="onSubmit">
                        <span v-if="showTrigger" class="confirm-trigger">Close</span>
                    </input-confirm>
                `,
            };

            onCancel.mockClear();
            onSubmit.mockClear();
            const falseWrapper = trackMount(FalseSlotHost, { global: globalMocks });
            expect(falseWrapper.findAll('a.u-button')).toHaveLength(2);
            await falseWrapper.findAll('a.u-button')[1].trigger('click');
            expect(onCancel).toHaveBeenCalledTimes(1);
            expect(onSubmit).toHaveBeenCalledTimes(1);
            expect(onSubmit).toHaveBeenCalledWith(false);

            // Truthy slot starts in 'pre' state
            const TruthySlotHost = {
                components: { InputConfirm },
                template: `
                    <input-confirm label="Delete?">
                        <span class="confirm-trigger">Delete</span>
                    </input-confirm>
                `,
            };

            const truthyWrapper = trackMount(TruthySlotHost, { global: globalMocks });
            expect(truthyWrapper.findAll('a.u-button')).toHaveLength(0);
            expect(truthyWrapper.find('.confirm-trigger').exists()).toBe(true);

            await truthyWrapper.find('.confirm-trigger').trigger('click');
            expect(truthyWrapper.findAll('a.u-button')).toHaveLength(2);
        });
    });

    describe('v-rawElement directive', () => {
        it('mounts a bare DOM Element and does not call appendChild again on re-render with the same value', async() => {
            const rawEl = document.createElement('span');
            rawEl.className = 'raw-child';
            rawEl.textContent = 'hello raw';

            const Host = {
                directives: { rawElement: rawElementDirective },
                data() {
                    return {
                        elRef: markRaw(rawEl),
                        counter: 0,
                    };
                },
                template: '<div class="raw-host" :data-count="counter" v-rawElement="elRef" />',
            };

            const wrapper = trackMount(Host);
            const hostEl = wrapper.find('.raw-host').element;

            expect(hostEl.childNodes).toHaveLength(1);
            expect(hostEl.firstChild).toBe(rawEl);
            expect(isProxy(hostEl.firstChild)).toBe(false);

            const appendSpy = jest.spyOn(hostEl, 'appendChild');
            wrapper.vm.counter = 1;
            await nextTick();

            expect(hostEl.getAttribute('data-count')).toBe('1');
            expect(appendSpy).not.toHaveBeenCalled();
            expect(hostEl.firstChild).toBe(rawEl);
            appendSpy.mockRestore();
        });

        it('mounts { el, data, props }, applies dataset and properties, skips re-append for same el, and swaps when el changes', async() => {
            const rawEl = document.createElement('div');
            rawEl.className = 'plugin-el';
            const rawEl2 = document.createElement('div');
            rawEl2.className = 'plugin-el-2';

            const Host = {
                directives: { rawElement: rawElementDirective },
                data() {
                    return {
                        pluginEl: markRaw(rawEl),
                        counter: 0,
                    };
                },
                template: `
                    <div
                        class="raw-host"
                        :data-count="counter"
                        v-rawElement="{ el: pluginEl, data: { foo: 'bar' }, props: { kiwi: { a: 1 } } }"
                    />
                `,
            };

            const wrapper = trackMount(Host);
            const hostEl = wrapper.find('.raw-host').element;

            expect(hostEl.childNodes).toHaveLength(1);
            expect(hostEl.firstChild).toBe(rawEl);
            expect(rawEl.dataset.foo).toBe('bar');
            expect(rawEl.kiwi).toEqual({ a: 1 });

            // Re-render creates a fresh object literal with the same el -> must not re-append
            const appendSpy = jest.spyOn(hostEl, 'appendChild');
            wrapper.vm.counter = 1;
            await nextTick();

            expect(appendSpy).not.toHaveBeenCalled();
            expect(hostEl.firstChild).toBe(rawEl);

            // Replacing with a different el swaps the child cleanly
            wrapper.vm.pluginEl = markRaw(rawEl2);
            await nextTick();

            expect(appendSpy).toHaveBeenCalledTimes(1);
            expect(hostEl.childNodes).toHaveLength(1);
            expect(hostEl.firstChild).toBe(rawEl2);
            expect(rawEl2.dataset.foo).toBe('bar');
            expect(rawEl2.kiwi).toEqual({ a: 1 });
            appendSpy.mockRestore();
        });
    });

    describe('v-focus directive', () => {
        it('focuses <input v-focus> on mount', () => {
            const Host = {
                directives: { focus: focusDirective },
                template: '<input class="direct-input" v-focus />',
            };

            const wrapper = trackMount(Host, { attachTo: document.body });
            const inputEl = wrapper.find('.direct-input').element;

            expect(inputEl.dataset.focus).toBe('true');
            expect(document.activeElement).toBe(inputEl);
        });

        it('focuses inner <input> on <div v-focus><input /></div> and <input-text v-focus />', () => {
            const DivHost = {
                directives: { focus: focusDirective },
                template: '<div v-focus><input class="nested-input" /></div>',
            };

            const divWrapper = trackMount(DivHost, { attachTo: document.body });
            const nestedInput = divWrapper.find('.nested-input').element;
            expect(document.activeElement).toBe(nestedInput);

            const InputTextHost = {
                components: { InputText },
                directives: { focus: focusDirective },
                data() {
                    return { val: '' };
                },
                template: '<input-text v-model="val" v-focus />',
            };

            const inputTextWrapper = trackMount(InputTextHost, { attachTo: document.body });
            const innerInput = inputTextWrapper.find('input').element;
            expect(document.activeElement).toBe(innerInput);
        });

        it('does NOT focus when v-focus="false"', () => {
            const Host = {
                directives: { focus: focusDirective },
                template: '<div><input class="no-focus" v-focus="false" /></div>',
            };

            const wrapper = trackMount(Host, { attachTo: document.body });
            const inputEl = wrapper.find('.no-focus').element;

            expect(inputEl.dataset.focus).toBe('false');
            expect(document.activeElement).not.toBe(inputEl);
        });
    });

    describe('v-resizeobserver directive', () => {
        let origResizeObserver;
        let observeSpy;
        let unobserveSpy;
        let disconnectSpy;
        let recordedCallbacks;

        beforeEach(() => {
            origResizeObserver = global.ResizeObserver;
            observeSpy = jest.fn();
            unobserveSpy = jest.fn();
            disconnectSpy = jest.fn();
            recordedCallbacks = [];

            class MockResizeObserver {
                constructor(cb) {
                    recordedCallbacks.push(cb);
                }
            }
            MockResizeObserver.prototype.observe = observeSpy;
            MockResizeObserver.prototype.unobserve = unobserveSpy;
            MockResizeObserver.prototype.disconnect = disconnectSpy;

            global.ResizeObserver = MockResizeObserver;
        });

        afterEach(() => {
            if (origResizeObserver === undefined) {
                delete global.ResizeObserver;
            } else {
                global.ResizeObserver = origResizeObserver;
            }
        });

        it('calls ResizeObserver.prototype.observe(el) on mount and unobserve(el) + disconnect() on unmount', () => {
            const onResize = jest.fn();
            const Host = {
                directives: { resizeobserver: resizeObserverDirective },
                methods: { onResize },
                template: '<div class="ro-target" v-resizeobserver="onResize" />',
            };

            const wrapper = trackMount(Host);
            const targetEl = wrapper.find('.ro-target').element;

            expect(recordedCallbacks).toHaveLength(1);
            recordedCallbacks[0]([{ target: targetEl }]);
            expect(onResize).toHaveBeenCalledTimes(1);
            expect(onResize).toHaveBeenCalledWith([{ target: targetEl }]);
            expect(observeSpy).toHaveBeenCalledTimes(1);
            expect(observeSpy).toHaveBeenCalledWith(targetEl);
            expect(unobserveSpy).not.toHaveBeenCalled();

            wrapper.unmount();

            expect(unobserveSpy).toHaveBeenCalledTimes(1);
            expect(unobserveSpy).toHaveBeenCalledWith(targetEl);
            expect(disconnectSpy).toHaveBeenCalledTimes(1);
        });

        it('falls back to a noop callback when no handler is provided', () => {
            const Host = {
                directives: { resizeobserver: resizeObserverDirective },
                template: '<div class="ro-noop" v-resizeobserver />',
            };

            const wrapper = trackMount(Host);
            const targetEl = wrapper.find('.ro-noop').element;

            expect(recordedCallbacks).toHaveLength(1);
            expect(typeof recordedCallbacks[0]).toBe('function');
            expect(() => recordedCallbacks[0]()).not.toThrow();
            expect(observeSpy).toHaveBeenCalledWith(targetEl);

            wrapper.unmount();
            expect(unobserveSpy).toHaveBeenCalledWith(targetEl);
            expect(disconnectSpy).toHaveBeenCalledTimes(1);
        });
    });

    describe('listenerMixin', () => {
        it('automatically unsubscribes DOM, $state ($on/$off), and EventEmitter (on/off) listeners on unmount without leaking listeningEvents', () => {
            const domTarget = document.createElement('button');
            const stateTarget = state.create();
            const emitterTarget = new EventEmitter();

            const onDomClick = jest.fn();
            const onStateEv = jest.fn();
            const onEmitterEv = jest.fn();

            const Host = {
                mixins: [listenerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            const offDom = wrapper.vm.listen(domTarget, 'click', onDomClick);
            wrapper.vm.listen(stateTarget, 'ev', onStateEv);
            wrapper.vm.listen(emitterTarget, 'ping', onEmitterEv);

            expect(typeof offDom).toBe('function');

            domTarget.dispatchEvent(new MouseEvent('click'));
            stateTarget.$emit('ev', 'payload');
            emitterTarget.emit('ping', 42);

            expect(onDomClick).toHaveBeenCalledTimes(1);
            expect(onStateEv).toHaveBeenCalledTimes(1);
            expect(onStateEv).toHaveBeenCalledWith('payload');
            expect(onEmitterEv).toHaveBeenCalledTimes(1);
            expect(onEmitterEv).toHaveBeenCalledWith(42);

            wrapper.unmount();

            domTarget.dispatchEvent(new MouseEvent('click'));
            stateTarget.$emit('ev', 'after-unmount');
            emitterTarget.emit('ping', 99);

            expect(onDomClick).toHaveBeenCalledTimes(1);
            expect(onStateEv).toHaveBeenCalledTimes(1);
            expect(onEmitterEv).toHaveBeenCalledTimes(1);
            expect(wrapper.vm.listeningEvents).toEqual([]);
        });

        it('supports manual unsubscribe via returned off() function and removes entry from listeningEvents', () => {
            const domTarget = document.createElement('button');
            const onClick = jest.fn();

            const Host = {
                mixins: [listenerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            const off = wrapper.vm.listen(domTarget, 'click', onClick);

            expect(wrapper.vm.listeningEvents).toHaveLength(1);
            off();
            expect(wrapper.vm.listeningEvents).toHaveLength(0);

            domTarget.dispatchEvent(new MouseEvent('click'));
            expect(onClick).not.toHaveBeenCalled();
        });

        it('listenOnce on DOM target fires handler exactly once on two clicks without infinite recursion and cleans up if unmounted early', () => {
            const domTarget = document.createElement('button');
            const onClick = jest.fn();

            const Host = {
                mixins: [listenerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            wrapper.vm.listenOnce(domTarget, 'click', onClick);

            const clickEvent1 = new MouseEvent('click');
            const clickEvent2 = new MouseEvent('click');
            domTarget.dispatchEvent(clickEvent1);
            domTarget.dispatchEvent(clickEvent2);

            expect(onClick).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledWith(clickEvent1);
            expect(wrapper.vm.listeningEvents).toHaveLength(0);

            // Early unmount before click must also detach the listener
            const earlyTarget = document.createElement('button');
            const earlyHandler = jest.fn();
            const earlyWrapper = trackMount(Host);
            earlyWrapper.vm.listenOnce(earlyTarget, 'click', earlyHandler);
            earlyWrapper.unmount();

            earlyTarget.dispatchEvent(new MouseEvent('click'));
            expect(earlyHandler).not.toHaveBeenCalled();
        });

        it('listenOnce on $state fires once on two emits and unsubscribes on early unmount', () => {
            const stateTarget = state.create();
            const onEv = jest.fn();
            const onEarlyEv = jest.fn();

            const Host = {
                mixins: [listenerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            wrapper.vm.listenOnce(stateTarget, 'ev', onEv);
            stateTarget.$emit('ev', 'first');
            stateTarget.$emit('ev', 'second');

            expect(onEv).toHaveBeenCalledTimes(1);
            expect(onEv).toHaveBeenCalledWith('first');

            const earlyWrapper = trackMount(Host);
            earlyWrapper.vm.listenOnce(stateTarget, 'early', onEarlyEv);
            earlyWrapper.unmount();

            stateTarget.$emit('early', 'never');
            expect(onEarlyEv).not.toHaveBeenCalled();
        });

        it('unmounts cleanly with zero warnings when no listeners were registered', () => {
            const Host = {
                mixins: [listenerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            expect(() => wrapper.unmount()).not.toThrow();
        });
    });

    describe('timerMixin', () => {
        beforeEach(() => {
            jest.useFakeTimers();
        });

        afterEach(() => {
            jest.useRealTimers();
        });

        it('automatically clears pending setTimeout and setInterval on unmount', () => {
            const onTimeout = jest.fn();
            const onInterval = jest.fn();

            const Host = {
                mixins: [timerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            wrapper.vm.setTimeout(onTimeout, 1000);
            wrapper.vm.setInterval(onInterval, 1000);

            jest.advanceTimersByTime(500);
            expect(onTimeout).not.toHaveBeenCalled();
            expect(onInterval).not.toHaveBeenCalled();

            wrapper.unmount();

            jest.advanceTimersByTime(3000);
            expect(onTimeout).not.toHaveBeenCalled();
            expect(onInterval).not.toHaveBeenCalled();
        });

        it('runs setTimeout and setInterval while mounted and cancels immediately via clearTimeout / clearInterval returning true', () => {
            const onTimeout = jest.fn();
            const onInterval = jest.fn();
            const onActiveTimeout = jest.fn();

            const Host = {
                mixins: [timerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            const tId = wrapper.vm.setTimeout(onTimeout, 1000);
            const iId = wrapper.vm.setInterval(onInterval, 1000);
            wrapper.vm.setTimeout(onActiveTimeout, 500);

            expect(wrapper.vm.clearTimeout(tId)).toBe(true);
            expect(wrapper.vm.clearTimeout(tId)).toBe(false);
            expect(wrapper.vm.clearTimeout(999999)).toBe(false);

            jest.advanceTimersByTime(1000);
            expect(onTimeout).not.toHaveBeenCalled();
            expect(onActiveTimeout).toHaveBeenCalledTimes(1);
            expect(onInterval).toHaveBeenCalledTimes(1);

            expect(wrapper.vm.clearInterval(iId)).toBe(true);
            expect(wrapper.vm.clearInterval(iId)).toBe(false);

            jest.advanceTimersByTime(3000);
            expect(onInterval).toHaveBeenCalledTimes(1);
        });

        it('unmounts cleanly with zero warnings when no timers were registered', () => {
            const Host = {
                mixins: [timerMixin],
                template: '<div />',
            };

            const wrapper = trackMount(Host);
            expect(() => wrapper.unmount()).not.toThrow();
        });
    });

    describe('i18next-vue & i18next@25 integration', () => {
        async function createTestI18n(resources, lng = 'en-us') {
            const instance = i18next.createInstance();
            await instance.init({
                lng,
                fallbackLng: 'en-us',
                lowerCaseLng: true,
                returnEmptyString: false,
                returnNull: false,
                showSupportNotice: false,
                interpolation: {
                    escapeValue: false,
                },
                resources,
            });
            return instance;
        }

        function createVueI18nShim(instance) {
            const i18nLoadedAt = ref(Date.now());
            const markI18nUpdated = () => {
                const now = Date.now();
                i18nLoadedAt.value = now > i18nLoadedAt.value ? now : i18nLoadedAt.value + 1;
            };
            instance.on('loaded', markI18nUpdated);
            instance.on('added', markI18nUpdated);
            instance.on('languageChanged', markI18nUpdated);
            if (instance.store) {
                instance.store.on('added', markI18nUpdated);
                instance.store.on('removed', markI18nUpdated);
            }

            return {
                i18next: instance,
                get i18nLoadedAt() {
                    return i18nLoadedAt.value;
                },
            };
        }

        it('falls back to en-us for missing, empty-string, and null translations without a custom $t mixin', async() => {
            const instance = await createTestI18n({
                'en-us': {
                    translation: {
                        greeting: 'Hello',
                        empty_key: 'English fallback for empty',
                        null_key: 'English fallback for null',
                        missing_key: 'English fallback for missing',
                    },
                },
                'fr-fr': {
                    translation: {
                        greeting: 'Bonjour',
                        empty_key: '',
                        null_key: null,
                    },
                },
            }, 'fr-fr');

            const Host = {
                template: `
                    <div>
                        <span class="greeting">{{ $t('greeting') }}</span>
                        <span class="empty">{{ $t('empty_key') }}</span>
                        <span class="null-val">{{ $t('null_key') }}</span>
                        <span class="missing">{{ $t('missing_key') }}</span>
                    </div>
                `,
            };

            const wrapper = trackMount(Host, {
                global: {
                    plugins: [[I18NextVue, { i18next: instance }]],
                },
            });

            expect(wrapper.find('.greeting').text()).toBe('Bonjour');
            expect(wrapper.find('.empty').text()).toBe('English fallback for empty');
            expect(wrapper.find('.null-val').text()).toBe('English fallback for null');
            expect(wrapper.find('.missing').text()).toBe('English fallback for missing');
        });

        it('resolves pluralization cleanly from real converted app.en-US.po, app.fr-FR.po, and app.ru-RU.po under i18next@25 with zero warnings', async() => {
            const localesDir = path.resolve('src/res/locales');
            const enUsJson = JSON.parse(await ConvertLocalesPlugin.convertPoData(
                'en-US',
                fs.readFileSync(path.join(localesDir, 'app.en-US.po'))
            ));
            const frFrJson = JSON.parse(await ConvertLocalesPlugin.convertPoData(
                'fr-FR',
                fs.readFileSync(path.join(localesDir, 'app.fr-FR.po'))
            ));
            const ruRuJson = JSON.parse(await ConvertLocalesPlugin.convertPoData(
                'ru-RU',
                fs.readFileSync(path.join(localesDir, 'app.ru-RU.po'))
            ));

            const instance = await createTestI18n({
                'en-us': { translation: enUsJson },
                'fr-fr': { translation: frFrJson },
                'ru-ru': { translation: ruRuJson },
            }, 'en-us');

            const Host = {
                template: `
                    <div>
                        <span class="zero">{{ $t('person', { count: 0 }) }}</span>
                        <span class="one">{{ $t('person', { count: 1 }) }}</span>
                        <span class="five">{{ $t('person', { count: 5 }) }}</span>
                        <span class="day-one">{{ $t('day', { count: 1 }) }}</span>
                        <span class="day-two">{{ $t('day', { count: 2 }) }}</span>
                        <span class="day-five">{{ $t('day', { count: 5 }) }}</span>
                    </div>
                `,
            };

            const wrapper = trackMount(Host, {
                global: {
                    plugins: [[I18NextVue, { i18next: instance }]],
                },
            });

            expect(wrapper.find('.zero').text()).toBe('0 people here');
            expect(wrapper.find('.one').text()).toBe('1 person here');
            expect(wrapper.find('.five').text()).toBe('5 people here');
            expect(wrapper.find('.day-one').text()).toBe('1 day');
            expect(wrapper.find('.day-five').text()).toBe('5 days');

            // Verify French plurals
            await instance.changeLanguage('fr-fr');
            await nextTick();
            await nextTick();
            expect(wrapper.find('.one').text()).toBe('1 membre ici');
            expect(wrapper.find('.five').text()).toBe('5 membres ici');

            // Verify Russian multi-category CLDR plurals (one/few/many/other) do not fall back to English
            await instance.changeLanguage('ru-ru');
            await nextTick();
            await nextTick();
            expect(wrapper.find('.day-one').text()).toBe('1 день');
            expect(wrapper.find('.day-two').text()).toBe('2 дней');
            expect(wrapper.find('.day-five').text()).toBe('5 дней');
            expect(warnSpy).not.toHaveBeenCalled();
        });

        it('reactively updates rendered text and api.vueI18n.i18nLoadedAt on changeLanguage and addResourceBundle', async() => {
            const instance = await createTestI18n({
                'en-us': {
                    translation: {
                        close: 'Close',
                    },
                },
                'fr-fr': {
                    translation: {
                        close: 'Fermer',
                    },
                },
            }, 'en-us');

            const vueI18n = createVueI18nShim(instance);
            const initialLoadedAt = vueI18n.i18nLoadedAt;

            const Host = {
                template: `
                    <div>
                        <span class="label">{{ $t('close') }}</span>
                        <span class="plugin-label">{{ $t('plugin_ns:title') }}</span>
                        <span class="loaded-at">{{ $i18n.i18nLoadedAt }}</span>
                    </div>
                `,
            };

            const wrapper = trackMount(Host, {
                global: {
                    plugins: [[I18NextVue, { i18next: instance }]],
                    mocks: {
                        $i18n: vueI18n,
                    },
                },
            });

            expect(wrapper.find('.label').text()).toBe('Close');
            expect(wrapper.find('.loaded-at').text()).toBe(String(initialLoadedAt));

            await instance.changeLanguage('fr-fr');
            await nextTick();
            await nextTick();

            const afterChangeLang = vueI18n.i18nLoadedAt;
            expect(afterChangeLang).toBeGreaterThan(initialLoadedAt);
            expect(wrapper.find('.label').text()).toBe('Fermer');
            expect(wrapper.find('.loaded-at').text()).toBe(String(afterChangeLang));

            // Dynamic plugin resource bundle addition via i18next.store 'added' event
            instance.addResourceBundle('fr-fr', 'plugin_ns', { title: 'Mon Plugin' });
            await nextTick();
            await nextTick();

            const afterAddBundle = vueI18n.i18nLoadedAt;
            expect(afterAddBundle).toBeGreaterThan(afterChangeLang);
            expect(wrapper.find('.plugin-label').text()).toBe('Mon Plugin');
            expect(wrapper.find('.loaded-at').text()).toBe(String(afterAddBundle));
        });

        it('mounts StartupError cleanly with error prop and pre-init $t fallback', () => {
            const wrapper = trackMount(StartupError, {
                props: { error: 'Config load failed' },
                global: {
                    mocks: {
                        $t: (key) => key,
                    },
                },
            });

            expect(wrapper.find('.kiwi-error-text').text()).toBe('Config load failed');
        });
    });
});

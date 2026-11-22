import { Comment, Fragment, Text, createVNode, isProxy, nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import { hasRenderedSlot } from '@/helpers/SlotUtils';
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
});

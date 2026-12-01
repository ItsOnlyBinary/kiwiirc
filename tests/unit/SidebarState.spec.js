import { computed, isReactive, nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import state from '@/libs/state';
import SidebarState from '@/components/SidebarState';

describe('SidebarState', () => {
    let appState;
    let instances;
    let warnSpy;

    function createSidebarState() {
        const instance = new SidebarState();
        instances.push(instance);
        return instance;
    }

    function setupChannelWithUser(nick = 'alice') {
        const network = appState.addNetwork('TestNet', 'me', { server: 'irc.example.com' });
        const channel = appState.addBuffer(network.id, '#test');
        appState.addMultipleUsersToBuffer(channel, [{ user: { nick }, modes: [] }]);
        appState.setActiveBuffer(network.id, '#test');
        const user = appState.getUser(network.id, nick);
        return { network, channel, user };
    }

    beforeEach(() => {
        appState = state.recreate();
        instances = [];
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(async() => {
        instances.forEach((instance) => {
            if (typeof instance.destroy === 'function') {
                instance.destroy();
            }
        });
        await nextTick();
        const vueWarns = warnSpy.mock.calls.filter(
            (args) => typeof args[0] === 'string' && args[0].includes('[Vue warn]')
        );
        warnSpy.mockRestore();
        expect(vueWarns).toEqual([]);
    });

    it('starts closed and supports show*, close, and toggle* methods on a channel buffer', () => {
        const { user } = setupChannelWithUser('alice');
        const sidebarState = createSidebarState();

        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');
        expect(sidebarState.sidebarUser).toBeNull();
        expect(sidebarState.activeComponent).toBeNull();
        expect(sidebarState.activeComponentProps).toBeNull();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        sidebarState.showNicklist();
        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.sidebarSection).toBe('nicklist');
        expect(sidebarState.section()).toBe('nicklist');

        sidebarState.showUser(user);
        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.sidebarSection).toBe('user');
        expect(sidebarState.sidebarUser).toBe(user);
        expect(sidebarState.section()).toBe('user');

        sidebarState.showBufferSettings();
        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.sidebarSection).toBe('settings');
        expect(sidebarState.sidebarUser).toBeNull();
        expect(sidebarState.section()).toBe('settings');

        sidebarState.showAbout();
        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.sidebarSection).toBe('about');
        expect(sidebarState.section()).toBe('about');

        sidebarState.close();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');
        expect(sidebarState.sidebarUser).toBeNull();
        expect(sidebarState.activeComponent).toBeNull();
        expect(sidebarState.activeComponentProps).toBeNull();
        expect(sidebarState.section()).toBe('');

        // toggleNicklist
        sidebarState.toggleNicklist();
        expect(sidebarState.section()).toBe('nicklist');
        sidebarState.toggleNicklist();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.section()).toBe('');

        // toggleUser
        sidebarState.toggleUser(user);
        expect(sidebarState.section()).toBe('user');
        expect(sidebarState.sidebarUser).toBe(user);
        sidebarState.toggleUser(user);
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.section()).toBe('');

        // toggleBufferSettings
        sidebarState.toggleBufferSettings();
        expect(sidebarState.section()).toBe('settings');
        sidebarState.toggleBufferSettings();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.section()).toBe('');

        // toggleAbout
        sidebarState.toggleAbout();
        expect(sidebarState.section()).toBe('about');
        sidebarState.toggleAbout();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.section()).toBe('');
    });

    it('reactively updates isOpen (app_width >= 900) and isDrawn (app_width < 900) when app_width changes', async() => {
        setupChannelWithUser('alice');
        appState.ui.app_width = 1024;
        const sidebarState = createSidebarState();

        const isOpenComputed = computed(() => sidebarState.isOpen);
        const isDrawnComputed = computed(() => sidebarState.isDrawn);

        const Host = {
            template: '<div :data-open="String(sidebarState.isOpen)" :data-drawn="String(sidebarState.isDrawn)" />',
            data() {
                return { sidebarState };
            },
        };
        const wrapper = mount(Host);

        expect(isOpenComputed.value).toBe(false);
        expect(isDrawnComputed.value).toBe(false);
        expect(wrapper.attributes('data-open')).toBe('false');
        expect(wrapper.attributes('data-drawn')).toBe('false');

        sidebarState.showNicklist();
        await nextTick();
        expect(isOpenComputed.value).toBe(true);
        expect(isDrawnComputed.value).toBe(false);
        expect(wrapper.attributes('data-open')).toBe('true');
        expect(wrapper.attributes('data-drawn')).toBe('false');

        // Exact boundary 899 -> drawn, not open
        appState.ui.app_width = 899;
        await nextTick();
        expect(isOpenComputed.value).toBe(false);
        expect(isDrawnComputed.value).toBe(true);
        expect(wrapper.attributes('data-open')).toBe('false');
        expect(wrapper.attributes('data-drawn')).toBe('true');

        // Medium / narrow / mobile widths -> drawn
        for (const narrowWidth of [560, 400, 320]) {
            appState.ui.app_width = narrowWidth;
            await nextTick();
            expect(isOpenComputed.value).toBe(false);
            expect(isDrawnComputed.value).toBe(true);
        }

        // Exact boundary 900 -> open, not drawn
        appState.ui.app_width = 900;
        await nextTick();
        expect(isOpenComputed.value).toBe(true);
        expect(isDrawnComputed.value).toBe(false);
        expect(wrapper.attributes('data-open')).toBe('true');
        expect(wrapper.attributes('data-drawn')).toBe('false');

        sidebarState.close();
        await nextTick();
        expect(isOpenComputed.value).toBe(false);
        expect(isDrawnComputed.value).toBe(false);
    });

    it('handles sidebar.component event with markRaw activeComponent and renders without Vue warnings', async() => {
        const sidebarState = createSidebarState();
        const MyComp = {
            name: 'MySidebarComp',
            props: ['a'],
            template: '<span class="custom-sidebar">{{ a }}</span>',
        };

        const Host = {
            template: '<div><component :is="sidebarState.activeComponent" v-if="sidebarState.activeComponent" v-bind="sidebarState.activeComponentProps" /></div>',
            data() {
                return { sidebarState };
            },
        };
        const wrapper = mount(Host);

        appState.$emit('sidebar.component', MyComp, { a: 1 });
        await nextTick();

        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.sidebarSection).toBe('component');
        expect(sidebarState.section()).toBe('component');
        expect(sidebarState.activeComponent).toBe(MyComp);
        expect(sidebarState.activeComponentProps).toEqual({ a: 1 });
        expect(isReactive(sidebarState.activeComponent)).toBe(false);
        expect(wrapper.find('.custom-sidebar').text()).toBe('1');

        // Default props to {} when omitted
        appState.$emit('sidebar.component', MyComp);
        await nextTick();
        expect(sidebarState.activeComponentProps).toEqual({});

        // Passing null closes the sidebar component
        appState.$emit('sidebar.component', null);
        await nextTick();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');
        expect(sidebarState.activeComponent).toBeNull();
        expect(sidebarState.activeComponentProps).toEqual({});
        expect(wrapper.find('.custom-sidebar').exists()).toBe(false);
    });

    it('removes the sidebar.component listener and cancels pending nextTick default on destroy()', async() => {
        appState.setting('sidebarDefault', 'nicklist');
        appState.ui.app_width = 1024;
        const sidebarState = createSidebarState();

        sidebarState.destroy();
        await nextTick();

        // Pending nextTick sidebarDefault check should not open a destroyed instance
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');

        const MyComp = { template: '<div />' };
        appState.$emit('sidebar.component', MyComp, { a: 1 });

        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');
        expect(sidebarState.activeComponent).toBeNull();
        expect(sidebarState.activeComponentProps).toBeNull();
    });

    it('handles section() edge cases: no active buffer, server buffer, query buffer, and absent user fallback', () => {
        const sidebarState = createSidebarState();

        // No active buffer
        sidebarState.showNicklist();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        // Server buffer (neither query nor channel)
        const { network, user } = setupChannelWithUser('alice');
        appState.setActiveBuffer(network.id, '*');
        expect(sidebarState.section()).toBe('');

        // Query buffer with known user keeps sidebarSection intact while showing user
        appState.addBuffer(network.id, 'alice');
        appState.setActiveBuffer(network.id, 'alice');
        sidebarState.showNicklist();
        expect(sidebarState.section()).toBe('user');
        expect(sidebarState.sidebarUser).toBe(user);
        expect(sidebarState.sidebarSection).toBe('nicklist');

        // Query buffer with unknown user returns ''
        appState.addBuffer(network.id, 'ghost');
        appState.setActiveBuffer(network.id, 'ghost');
        expect(sidebarState.section()).toBe('');

        // Channel buffer when sidebarUser is not in channel falls back permanently to nicklist
        const otherChannel = appState.addBuffer(network.id, '#empty');
        appState.setActiveBuffer(network.id, otherChannel.name);
        sidebarState.showUser(user);
        expect(sidebarState.section()).toBe('nicklist');
        expect(sidebarState.sidebarSection).toBe('nicklist');

        // Unknown sidebarSection on a channel returns ''
        sidebarState.sidebarSection = 'unknown';
        expect(sidebarState.section()).toBe('');
    });

    it('applies sidebarDefault on nextTick only when app_width >= 900', async() => {
        appState.setting('sidebarDefault', 'nicklist');
        appState.ui.app_width = 900;
        const desktopSidebar = createSidebarState();
        expect(desktopSidebar.sidebarOpen).toBe(false);

        await nextTick();
        expect(desktopSidebar.sidebarOpen).toBe(true);
        expect(desktopSidebar.sidebarSection).toBe('nicklist');

        // Below lg boundary (899) should stay closed
        appState.ui.app_width = 899;
        const narrowSidebar = createSidebarState();
        await nextTick();
        expect(narrowSidebar.sidebarOpen).toBe(false);
        expect(narrowSidebar.sidebarSection).toBe('');

        // Empty sidebarDefault should stay closed even on wide screens
        appState.setting('sidebarDefault', '');
        appState.ui.app_width = 1024;
        const disabledSidebar = createSidebarState();
        await nextTick();
        expect(disabledSidebar.sidebarOpen).toBe(false);
        expect(disabledSidebar.sidebarSection).toBe('');
    });

    it('does not auto-open sidebarDefault in embedded mode even on wide containers, while allowing manual toggle', async() => {
        setupChannelWithUser('alice');
        appState.setting('sidebarDefault', 'nicklist');
        appState.setting('layout.mode', 'embedded');
        appState.setting('layout.showSidebar', true);
        appState.ui.app_width = 1200;

        const sidebarState = createSidebarState();
        await nextTick();

        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.sidebarSection).toBe('');
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        // Manual toggle still opens the nicklist when showSidebar is true
        sidebarState.showNicklist();
        expect(sidebarState.sidebarOpen).toBe(true);
        expect(sidebarState.section()).toBe('nicklist');
        expect(sidebarState.isOpen).toBe(true);
        expect(sidebarState.isDrawn).toBe(false);
    });

    it('keeps sidebar closed across all show* methods and sidebar.component when layout.showSidebar is false', async() => {
        const { user } = setupChannelWithUser('alice');
        appState.setting('layout.showSidebar', false);
        appState.setting('sidebarDefault', 'nicklist');
        appState.ui.app_width = 1200;

        const sidebarState = createSidebarState();
        await nextTick();

        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        sidebarState.showNicklist();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        sidebarState.showUser(user);
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        sidebarState.showBufferSettings();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        sidebarState.showAbout();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        const CustomSidebar = { template: '<div class="blocked-sidebar" />' };
        appState.$emit('sidebar.component', CustomSidebar, { foo: 'bar' });
        await nextTick();
        expect(sidebarState.sidebarOpen).toBe(false);
        expect(sidebarState.activeComponent).toBeNull();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);

        // Also stays closed at narrow widths
        appState.ui.app_width = 400;
        sidebarState.showNicklist();
        expect(sidebarState.section()).toBe('');
        expect(sidebarState.isOpen).toBe(false);
        expect(sidebarState.isDrawn).toBe(false);
    });
});

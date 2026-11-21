import { mount } from '@vue/test-utils';
import StartupError from '@/components/StartupError';

describe('StartupError.vue', () => {
    it('should render correct contents', () => {
        const wrapper = mount(StartupError, {
            props: { error: 'some error' },
            global: {
                mocks: {
                    $t: (key) => key,
                },
            },
        });
        expect(wrapper.find('span.kiwi-error-text').text()).toEqual('some error');
    });
});

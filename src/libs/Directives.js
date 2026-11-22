function applyRawElement(el, value) {
    if (value.nodeName) {
        el.appendChild(value);
    } else if (value.el) {
        const rawEl = value.el;
        el.appendChild(rawEl);

        // Add any data attributes to the raw element
        if (value.data) {
            Object.keys(value.data).forEach((key) => {
                rawEl.dataset[key] = value.data[key];
            });
        }

        // Add any properties to the raw element
        if (value.props) {
            Object.keys(value.props).forEach((key) => {
                rawEl[key] = value.props[key];
            });
        }
    }
}

// Allow adding existing raw elements to component templates
// Eg: <div v-rawElement="domElement"></div>
// Eg: <div v-rawElement="{el: domElement, data:{foo:'bar'}}"></div>
export const rawElementDirective = {
    mounted(el, binding) {
        if (binding.value) {
            applyRawElement(el, binding.value);
        }
    },
    updated(el, binding) {
        if (!binding.value || binding.value === binding.oldValue) {
            return;
        }
        if (binding.value.el && binding.oldValue?.el && binding.value.el === binding.oldValue.el) {
            return;
        }
        el.innerHTML = '';
        applyRawElement(el, binding.value);
    },
};

// Global custom directive `v-focus`
export const focusDirective = {
    // Support conditional eg. v-focus="false"
    beforeMount(el, binding) {
        el.dataset.focus = String(binding.value === undefined || !!binding.value);
    },
    // When the bound element is inserted into the DOM...
    mounted(el) {
        // dataset properties are strings
        if (el.dataset.focus !== 'true') {
            return;
        }
        // Element is input so focus it
        if (el.tagName === 'INPUT') {
            el.focus();
            return;
        }
        // Try to focus the first input element
        const input = el.getElementsByTagName('input')[0];
        if (input) {
            input.focus();
        }
    },
};

const ROSymbol = Symbol('resizeobserver');

export const resizeObserverDirective = {
    mounted(el, binding) {
        const cb = binding.value || (() => {});
        el[ROSymbol] = new ResizeObserver(cb);
        el[ROSymbol].observe(el);
    },
    unmounted(el) {
        el[ROSymbol]?.unobserve(el);
        el[ROSymbol]?.disconnect();
        delete el[ROSymbol];
    },
};

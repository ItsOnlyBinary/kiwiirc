<template>
    <div
        v-rawElement="{
            el: pluginElement,
            props: {
                kiwi: {
                    ...pluginProps,
                },
            },
        }"
    />
</template>

<script>

'kiwi public';

export default {
    props: {
        pluginElement: Element,
        pluginProps: Object,
    },
};

</script>

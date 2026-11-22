import { Comment, Fragment, Text } from 'vue';

function hasContentNodes(vnodes) {
    if (!Array.isArray(vnodes)) {
        return false;
    }
    return vnodes.some((vnode) => {
        if (!vnode || vnode.type === Comment) {
            return false;
        }
        if (vnode.type === Text) {
            return typeof vnode.children === 'string' && vnode.children.trim().length > 0;
        }
        if (vnode.type === Fragment) {
            return hasContentNodes(vnode.children);
        }
        return true;
    });
}

export function hasRenderedSlot(slotFn) {
    if (typeof slotFn !== 'function') {
        return false;
    }
    return hasContentNodes(slotFn());
}

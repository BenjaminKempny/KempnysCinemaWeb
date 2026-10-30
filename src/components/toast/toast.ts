import './toast.scss';

interface Toast {
    text: string
    action?: { text: string, onClick: () => void }
}

let toastContainer: HTMLDivElement;

function getToastContainer() {
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.classList.add('toastContainer');
        document.body.appendChild(toastContainer);
    }

    return toastContainer;
}

function remove(elem: HTMLElement) {
    setTimeout(function () {
        elem.parentNode?.removeChild(elem);
    }, 300);
}

function animateRemove(elem: HTMLElement, delay = 3300) {
    setTimeout(function () {
        elem.classList.add('toastHide');
        remove(elem);
    }, delay);
}

export default function (options: string | Toast) {
    if (typeof options === 'string') {
        options = {
            text: options
        } as Toast;
    }

    const elem = document.createElement('div');
    elem.classList.add('toast');
    elem.textContent = options.text;

    const { action } = options;
    if (action) {
        const link = document.createElement('button');
        link.type = 'button';
        link.classList.add('toastAction');
        link.textContent = action.text;
        link.addEventListener('click', () => {
            action.onClick();
            elem.parentNode?.removeChild(elem);
        });
        elem.appendChild(link);
    }

    getToastContainer().appendChild(elem);

    setTimeout(function () {
        elem.classList.add('toastVisible');

        animateRemove(elem, action ? 6300 : 3300);
    }, 300);
}

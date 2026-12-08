// The front end for both pages.
// Both pages load this file. Each section runs only if its element is on the page.

// Send a request to the PHP backend and return the JSON reply.
// 'async' and 'await' let us wait for the server without freezing the page.
async function api(url, options) {
    const response = await fetch(url, options);
    const data = await response.json();
    // ok is false for error codes such as 404 or 422.
    if (!response.ok) {
        throw new Error(data.error);
    }
    return data;
}

// Show an error message in the red box at the top of the page.
function showError(error) {
    const box = document.getElementById('message');
    box.textContent = error.message;
    box.classList.remove('d-none');
}

// ----- Page 1: list the items -----
const list = document.getElementById('list');

// Fetch the items and rebuild the list on screen.
async function showItems() {
    const items = await api('api.php');
    // Clear the old rows first, so nothing appears twice.
    list.replaceChildren();
    const count = document.getElementById('item-count');
    if (count) {
        count.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
    }

    if (items.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'empty-state';
        const icon = document.createElement('div');
        icon.className = 'empty-icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '+';
        const heading = document.createElement('h3');
        heading.textContent = 'No items yet';
        const description = document.createElement('p');
        description.textContent = 'Add the first item to get started.';
        const addLink = document.createElement('a');
        addLink.className = 'btn btn-primary';
        addLink.href = 'add.html';
        addLink.textContent = 'Add item';
        empty.append(icon, heading, description, addLink);
        list.append(empty);
        return;
    }

    for (const item of items) {
        // CHANGE: choose what each row shows.
        // textContent (not innerHTML) stops users injecting code into your page.
        const avatar = document.createElement('span');
        avatar.className = 'item-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = item.name.trim().charAt(0) || '?';

        const copy = document.createElement('span');
        copy.className = 'item-copy';
        const name = document.createElement('span');
        name.className = 'item-name';
        name.textContent = item.name;
        const text = document.createElement('span');
        text.className = 'item-details';
        text.textContent = item.details || 'No details';
        copy.append(name, text);

        const button = document.createElement('button');
        button.className = 'btn btn-sm delete-button';
        button.textContent = 'Delete';
        button.setAttribute('aria-label', `Delete ${item.name}`);
        // Delete this item, then reload the list.
        button.onclick = async () => {
            button.disabled = true;
            button.textContent = 'Deleting...';
            try {
                await api(`api.php?id=${item.id}`, { method: 'DELETE' });
                await showItems();
            } catch (error) {
                showError(error);
                button.disabled = false;
                button.textContent = 'Delete';
            }
        };

        // Build the row and add it to the page.
        const row = document.createElement('li');
        row.className = 'item-card';
        row.append(avatar, copy, button);
        list.append(row);
    }
}

if (list) {
    showItems().catch(showError);
}

// ----- Page 2: add an item -----
const form = document.getElementById('add-form');

if (form) {
    form.addEventListener('submit', async (event) => {
        // Stop the browser reloading the page; we send the data ourselves.
        event.preventDefault();
        // CHANGE: send your own fields.
        const item = {
            name: document.getElementById('name').value,
            details: document.getElementById('details').value,
        };
        try {
            // JSON.stringify turns the object into text that PHP can read.
            await api('api.php', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(item),
            });
            // Saved: go back to the list.
            window.location.href = 'index.html';
        } catch (error) {
            showError(error);
        }
    });
}

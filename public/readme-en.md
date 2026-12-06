## Operation Steps

1. On first entry, the participant list is empty. You can click **Use Sample List** to preview the draw experience, or import your own roster:

    a. Open **Event Setup → Personnel List**, click **Download Template**, and fill in your participant data (keep the column headers unchanged).

    b. On the same page, click **Import Excel List** to upload your file (you can also append individual participants via **Add Person**).

2. Open **Event Setup → Prize Configuration** to configure your prizes:

    - **Prize Name**: Keep it short for clear projection on the draw screen.
    - **Full Participation**: When enabled, people who already won other prizes remain eligible (still never winning the same prize twice).
    - **Winners**: Accepts integers from `1–20,000` and cannot be lower than the drawn count. Click **Settings** to configure custom batch sizes.
    - **Completed**: Manually toggles a prize's completion status without deleting winner records in **Winner List**.
    - **Image**: Choose from built-in assets or upload custom images in **Images Management**.
    - **Order**: Use the **Move Up / Move Down** buttons on the left of each prize header to reorder draws.

Once these two steps are done, click **Go to Draw Screen** to start the event.

## Feature Guide

1. **Temporary Draw**: Click the **+** button next to the prize list on the home screen to add an on-the-fly temporary prize. Only one temporary prize can be active at a time; once completed, the draw automatically returns to the regular prize list.
2. **Roster & Winner Management**: Supports keyword search, status/prize filters, and pagination. Export the full roster from **Personnel List**, export winners from **Winner List**, or move a winner back to the pool to automatically roll back prize progress.
3. **Images & Music Management**: Includes 5 built-in images and 11 bundled offline audio tracks, plus local image and audio uploads stored only in the browser's `IndexedDB`. Music Management also provides persistent volume, mute, and reset controls.
4. **Music Quick Controls**: On the floating music button, **left-click** to play/pause and **right-click** to skip to the next track.
5. **Visual & Pattern Settings**: In **Interface Settings**, preview card contrast live, adjust columns/card size/font size, click grid cells to customize the highlight pattern, and toggle **Always Show Prize List** or **Avatar Display**.
6. **Backup & Restore**: At the bottom of **Interface Settings**, export or restore a full JSON backup (up to 200 MB) containing participants, winners, prizes, interface settings, and uploaded media. A snapshot of the current event is downloaded automatically before restoring or resetting.
7. **Animation Timing**: On the draw screen, action buttons update after transition animations finish.

## Shortcuts

Keyboard shortcuts available on the draw screen:

| Shortcut | Action |
| --- | --- |
| Space | Enter Draw / Start / Draw Lucky Winner / Continue |
| Esc | Cancel current draw result |

## Lottery Algorithm

This project uses cryptographically secure random sampling to ensure fairness:

- **Unbiased Random Sampling**: Uses the browser's `crypto.getRandomValues()` with rejection sampling so every eligible participant has an identical probability of being selected.
- **Draw Without Replacement**: Winners are removed from the standard participant pool to prevent duplicate wins.
- **Dynamic Participant Pool**: The eligible pool updates after each draw to keep subsequent rounds fair.
- **Batch Drawing Support**: Supports splitting a prize into multiple draw batches (up to 10 winners displayed per round).

Open Source Code: [https://github.com/ElioGrove/elio-lucky-draw](https://github.com/ElioGrove/elio-lucky-draw)

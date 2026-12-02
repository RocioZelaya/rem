import type es from '../es/story';
import type { Shape } from '../types';

const story: Shape<typeof es> = {
  video: 'video',
  sheet: {
    help: 'Take a photo, record a video or pick one from your gallery. Then add text and music and post it to your Instagram account.',
    recordVideo: 'record video',
  },
  longVideo: {
    title: 'Long video',
    msg: 'This video is {secs} s long and stories go up to 60 s: the first 60 will be used.',
  },
  sound: {
    muteA11y: 'Mute the video',
    unmuteA11y: 'Unmute the video',
    muted: 'muted',
  },
  music: {
    button: 'music',
    a11y: 'Add music to the story',
    title: 'music',
    help: 'Your saved Instagram audios. Tap one to listen and pick where it starts.',
    empty: 'You have no saved audios. On Instagram, tap the audio name on a reel and save it: it shows up here.',
    loadFailed: "Couldn't load your saved audios",
    more: 'see more',
    from: 'from {time} · {secs} s',
    back: '−5 s',
    forward: '+5 s',
    backA11y: 'Start 5 seconds earlier',
    forwardA11y: 'Start 5 seconds later',
    barA11y: 'Pick where the music starts',
    use: 'use this part',
    remove: 'remove music',
    chipA11y: 'Change the music: {title}',
    playA11y: 'Listen to {title} by {artist}',
    noArtist: 'original audio',
  },
  steps: {
    capturing: 'placing the text…',
    downloading: 'downloading the music…',
    composing: 'making the video… {pct}%',
    processing: 'Instagram is processing the video… {secs} s',
  },
  confirmMsg: 'The video is ready ({secs} s). It goes to your Instagram account.',
  errors: {
    uploadFailed: "Couldn't upload the video ({errors}). Try again in a while.",
    igVideoFormat: "Instagram didn't accept the video (format, length or size).",
    igProcessFailed: "Instagram couldn't process the video",
    igSlow: 'Instagram took more than 3 minutes to process the video. Check in a while whether it was posted before retrying.',
    composeFailed: "Couldn't make the video",
    downloadFailed: "Couldn't download the music",
    noModule: "This rem build can't make videos: the app needs an update.",
  },
};

export default story;

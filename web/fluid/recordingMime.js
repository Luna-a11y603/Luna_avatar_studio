// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// FLUID v4: soft-body motion for a painted area of the picture.
export const recordingMimeCandidates = [
    'video/mp4;codecs=avc1.640033',
    'video/mp4;codecs=avc1',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4'
];
export const detectRecordingMime = (isTypeSupported)=>{
    const detector = isTypeSupported ?? (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' ? MediaRecorder.isTypeSupported.bind(MediaRecorder) : undefined);
    if (!detector) return null;
    return recordingMimeCandidates.find((mime)=>detector(mime)) ?? null;
};

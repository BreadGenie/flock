# Record the shared stage as a durable processing job

Start one host-authorized Capture for video, transcription or both, reserving all selected outputs together, refusing encrypted Sessions and granting the video renderer a separate receive-only Shared Stage attachment. Write separate temporary outputs per attempt, publish only the selected terminal result atomically, and retain durable readback with attempt fencing. Meter actual eligible recording duration in milliseconds with the authorized capture attachment as the attribution boundary.

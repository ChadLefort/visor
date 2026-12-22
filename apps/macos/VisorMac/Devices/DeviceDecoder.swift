import CoreMedia
import VideoToolbox
import VisorKit

/// Turns a device's records into pictures away from the main thread, in the order they came.
actor DeviceDecoder {
  enum Output: Sendable {
    case size(CGSize)
    case seed(CGImage)
    case frame(IOSurface)
  }

  private var video: DeviceVideo
  private var session: VTDecompressionSession?

  init(platform: Device.Platform) { video = DeviceVideo(platform: platform) }

  func read(_ record: Data) -> [Output] {
    video.read(record).compactMap { output in
      switch output {
      case .size(let size): .size(size)
      case .seed(let image): .seed(image)
      case .frame(let sample): decode(sample).map(Output.frame)
      }
    }
  }

  private func decode(_ sample: CMSampleBuffer) -> IOSurface? {
    guard let format = CMSampleBufferGetFormatDescription(sample) else { return nil }

    if let session, !VTDecompressionSessionCanAcceptFormatDescription(session, formatDescription: format) { end() }

    if session == nil {
      let surfaces = [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()] as CFDictionary

      VTDecompressionSessionCreate(
        allocator: nil, formatDescription: format, decoderSpecification: nil, imageBufferAttributes: surfaces,
        outputCallback: nil, decompressionSessionOut: &session)
    }

    guard let session else { return nil }

    let decoded = DecodedFrame()
    let status = VTDecompressionSessionDecodeFrame(session, sampleBuffer: sample, flags: [], infoFlagsOut: nil) {
      status, _, image, _, _ in
      if status == noErr { decoded.surface = image.flatMap { CVPixelBufferGetIOSurface($0)?.takeUnretainedValue() } }
    }

    VTDecompressionSessionWaitForAsynchronousFrames(session)

    guard status == noErr, let surface = decoded.surface else {
      end()

      return nil
    }

    return surface
  }

  private func end() {
    if let session { VTDecompressionSessionInvalidate(session) }

    session = nil
  }
}

// oxlint-disable-next-line visor/comments -- VideoToolbox decodes synchronously without the asynchronous flag
/// Where the decoder's callback leaves its frame; it runs before the decode call returns, as the frame is decoded
/// without the asynchronous flag.
nonisolated private final class DecodedFrame: @unchecked Sendable {
  var surface: IOSurface?
}

import VisorKit

extension GhostSamples {
  static let containers: [ContainerItem] = containerReadings.map { ContainerItem(fleet: $0) }

  private static let containerReadings: [FleetContainer] = decode(
    (0..<8).map { index in
      let name = ["postgres", "media-server", "reverse-proxy", "cache"][index % 4]

      return
        #"{"id":"ghost-\#(index)","name":"\#(name)","image":"library/image:latest","status":"Up 3 days","cpu":4,"memory":134217728,"recv":1024,"sent":1024,"systemId":"web-1","system":"web-1"}"#
    })
}

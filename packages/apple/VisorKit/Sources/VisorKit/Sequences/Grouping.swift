extension Sequence {
  public func grouped<Key: Hashable>(by key: (Element) -> Key) -> [(key: Key, items: [Element])] {
    var places: [Key: Int] = [:]
    var groups: [(key: Key, items: [Element])] = []

    for item in self {
      let key = key(item)

      if let place = places[key] {
        groups[place].items.append(item)
      } else {
        places[key] = groups.count
        groups.append((key, [item]))
      }
    }

    return groups
  }

  public func unique<Key: Hashable>(by key: (Element) -> Key) -> [Element] {
    var seen: Set<Key> = []

    return filter { seen.insert(key($0)).inserted }
  }
}

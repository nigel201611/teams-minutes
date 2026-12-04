// Create the two virtual audio devices teams-minutes needs to capture online
// meetings on macOS:
//   - a stacked multi-output device (BlackHole + speakers/headphones) that
//     Teams should play to, so BlackHole receives the meeting audio
//   - an aggregate device (BlackHole + microphone) selected as the recorder
//     input, so both remote participants and the local speaker get recorded
//
// Usage (before running, install BlackHole: brew install blackhole-2ch):
//   swift scripts/make-macos-audio-devices.swift [blackhole] [output] [input]
//
// Defaults: "BlackHole 2ch", "External Headphones", "External Microphone".
// The script prints every device it finds so you can pass the right names.
// Devices with the same target names are left untouched (idempotent).
//
// Devices created through the CoreAudio API may not survive a reboot; rerun
// the script, or create them once in Audio MIDI Setup manually (see README).
import Foundation
import CoreAudio

func deviceName(_ id: AudioDeviceID) -> String {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioObjectPropertyName,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var value: CFString = "" as CFString
    var size = UInt32(MemoryLayout<CFString>.size)
    let err = AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value)
    return err == noErr ? (value as String) : ""
}

func deviceUID(_ id: AudioDeviceID) -> String {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioDevicePropertyDeviceUID,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var value: CFString = "" as CFString
    var size = UInt32(MemoryLayout<CFString>.size)
    let err = AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value)
    return err == noErr ? (value as String) : ""
}

func allDevices() -> [AudioDeviceID] {
    var address = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var size: UInt32 = 0
    AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size)
    let count = Int(size) / MemoryLayout<AudioDeviceID>.size
    var ids = [AudioDeviceID](repeating: 0, count: count)
    AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &ids)
    return ids
}

func createAggregate(name: String, uid: String, stacked: Bool, subUIDs: [String]) -> OSStatus {
    let subDevices: [[String: Any]] = subUIDs.map {
        [
            kAudioSubDeviceUIDKey as String: $0,
            kAudioSubDeviceDriftCompensationKey as String: UInt32(1),
        ]
    }
    let description: [String: Any] = [
        kAudioAggregateDeviceNameKey as String: name,
        kAudioAggregateDeviceUIDKey as String: uid,
        kAudioAggregateDeviceIsStackedKey as String: stacked ? UInt32(1) : UInt32(0),
        kAudioAggregateDeviceIsPrivateKey as String: UInt32(0),
        kAudioAggregateDeviceSubDeviceListKey as String: subDevices,
    ]
    var deviceID = AudioDeviceID(0)
    return AudioHardwareCreateAggregateDevice(description as CFDictionary, &deviceID)
}

let args = CommandLine.arguments
let blackHoleName = args.count > 1 ? args[1] : "BlackHole 2ch"
let outputName = args.count > 2 ? args[2] : "External Headphones"
let inputName = args.count > 3 ? args[3] : "External Microphone"

var byName: [String: String] = [:]
for device in allDevices() {
    let name = deviceName(device)
    let uid = deviceUID(device)
    if !name.isEmpty && !uid.isEmpty {
        byName[name] = uid
        print("found: \(name)")
    }
}

let wanted: [(name: String, uid: String, stacked: Bool, subDevices: [String])] = [
    ("多输出（会议）", "com.teamsminutes.multiout", true, [blackHoleName, outputName]),
    ("聚合（会议录音）", "com.teamsminutes.aggregate", false, [blackHoleName, inputName]),
]

for item in wanted {
    if byName[item.name] != nil {
        print("exists: \(item.name)")
        continue
    }
    var subUIDs: [String] = []
    var missing = false
    for sub in item.subDevices {
        guard let uid = byName[sub] else {
            print("missing device: \(sub)（用参数指定正确的设备名）")
            missing = true
            break
        }
        subUIDs.append(uid)
    }
    if missing { continue }
    let status = createAggregate(
        name: item.name,
        uid: item.uid,
        stacked: item.stacked,
        subUIDs: subUIDs
    )
    print("create \(item.name): \(status == noErr ? "OK" : "failed (\(status))")")
}

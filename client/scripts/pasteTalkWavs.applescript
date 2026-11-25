on run argv
    if (count of argv) is less than 1 then error "Missing WAV part number."
    set partNumber to item 1 of argv as integer
    if partNumber is 1 then
        set nudgeCount to 1
    else if partNumber is 2 then
        set nudgeCount to 4
    else
        error "Unknown WAV part number: " & partNumber
    end if

    set currentStep to "start Premiere WAV track move"
    tell application "System Events"
        set premiereProcesses to every application process whose name starts with ¬
            "Adobe Premiere Pro"
        if (count of premiereProcesses) is 0 then error "Adobe Premiere Pro is not running."
        set premiereProcess to item 1 of premiereProcesses

        tell premiereProcess
            set frontmost to true
            try
                set currentStep to "focus the TALK Timeline"
                keystroke "3" using shift down
                delay 0.25

                -- ExtendScript selected the exact three intact TrackItems.
                -- Premiere's native Nudge Clip Selection Up command preserves
                -- their timing, duration, in/out points, and channel mapping.
                set currentStep to "nudge WAV P" & partNumber & " to A1-A3"
                repeat nudgeCount times
                    key code 126 using option down
                    delay 0.2
                end repeat
                delay 0.5
            on error errorMessage number errorNumber
                if errorMessage is "" then set errorMessage to ¬
                    "Premiere returned accessibility error " & errorNumber
                error "Failed to " & currentStep & ": " & errorMessage number errorNumber
            end try
        end tell
    end tell
    return "ready"
end run

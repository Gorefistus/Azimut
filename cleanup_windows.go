package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/go-ole/go-ole"
	"golang.org/x/sys/windows"
)

// A copied file can trigger the same Create event as a new EFT screenshot.
// Keep old, unrecognised and manually imported files out of both cleanup modes.
func freshShot(s screenshot) bool {
	if filepath.Base(s.name) != s.name {
		return false
	}
	p, err := parsePosition(s.name)
	if err != nil || p != s.Position {
		return false
	}
	at := time.UnixMilli(s.At)
	for _, layout := range []string{"2006-01-02[15-04]", "2006-01-02[15-04-05]", "2006-01-02_15-04-05"} {
		if len(s.name) < len(layout) {
			continue
		}
		ts, err := time.ParseInLocation(layout, s.name[:len(layout)], time.Local)
		if err == nil && !at.Before(ts) && at.Sub(ts) < 65*time.Second {
			return true
		}
	}
	return false
}

// Record the identity before queueing work. A mode change or a replacement
// with the same name must never turn a pending action into a permanent delete.
type shotCleanup struct {
	mode  string
	first windows.ByHandleFileInformation
}

func (t *tracker) prepareCleanup(s screenshot) shotCleanup {
	if t.cleanup == nil || !freshShot(s) || time.Since(time.UnixMilli(s.At)).Abs() > 30*time.Second {
		return shotCleanup{}
	}
	mode := t.cleanup()
	if mode != deleteShots && mode != recycleShots {
		return shotCleanup{}
	}
	path := filepath.Join(t.shots, s.name)
	if !localShotPath(path) {
		return shotCleanup{}
	}
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return shotCleanup{}
	}
	h, err := windows.CreateFile(ptr, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return shotCleanup{}
	}
	defer windows.CloseHandle(h)
	plan := shotCleanup{mode: mode}
	if windows.GetFileInformationByHandle(h, &plan.first) != nil || plan.first.FileAttributes&(windows.FILE_ATTRIBUTE_DIRECTORY|windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
		return shotCleanup{}
	}
	return plan
}

func (t *tracker) cleanShot(ctx context.Context, s screenshot, plan shotCleanup) {
	if plan.mode != deleteShots && plan.mode != recycleShots {
		return
	}
	path := filepath.Join(t.shots, s.name)
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return
	}
	access := uint32(windows.GENERIC_READ)
	if plan.mode == deleteShots {
		access |= windows.DELETE
	}
	for i := 0; i < 10; i++ {
		select {
		case <-ctx.Done():
			return
		case <-time.After(200 * time.Millisecond):
		}
		if t.cleanup() != plan.mode {
			return
		}
		h, err := windows.CreateFile(ptr, access, 0, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if err != nil {
			continue
		}
		var info windows.ByHandleFileInformation
		if windows.GetFileInformationByHandle(h, &info) != nil ||
			info.FileAttributes&(windows.FILE_ATTRIBUTE_DIRECTORY|windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0 ||
			info.VolumeSerialNumber != plan.first.VolumeSerialNumber ||
			info.FileIndexHigh != plan.first.FileIndexHigh || info.FileIndexLow != plan.first.FileIndexLow ||
			info.CreationTime != plan.first.CreationTime {
			windows.CloseHandle(h)
			return
		}
		if info.FileSizeHigh == 0 && info.FileSizeLow == 0 {
			windows.CloseHandle(h)
			continue
		}
		if plan.mode == deleteShots {
			// Delete through the verified, exclusive handle. Never re-open by name.
			file := os.NewFile(uintptr(h), path)
			if !completePNG(file) {
				file.Close()
				continue
			}
			if ctx.Err() != nil || t.cleanup() != deleteShots {
				file.Close()
				return
			}
			disposition := [4]byte{1}
			err = windows.SetFileInformationByHandle(h, windows.FileDispositionInfo, &disposition[0], uint32(len(disposition)))
			closed := file.Close()
			if err == nil && closed == nil {
				return
			}
			break
		}
		windows.CloseHandle(h)
		if ctx.Err() != nil || t.cleanup() != recycleShots {
			return
		}
		if recycleFile(path) {
			return
		}
		break
	}
	if plan.mode == deleteShots {
		t.emit("invalid", "Точка сохранена. Не удалось безвозвратно удалить снимок.")
	} else {
		t.emit("invalid", "Точка сохранена. Не удалось отправить снимок в корзину.")
	}
}

// Only check the PNG signature and final IEND chunk. No image decoding.
func completePNG(f *os.File) bool {
	info, err := f.Stat()
	if err != nil || info.Size() < 45 {
		return false
	}
	var start [8]byte
	var end [12]byte
	if _, err = f.ReadAt(start[:], 0); err != nil || string(start[:]) != "\x89PNG\r\n\x1a\n" {
		return false
	}
	_, err = f.ReadAt(end[:], info.Size()-12)
	return err == nil && string(end[:]) == "\x00\x00\x00\x00IEND\xaeB\x60\x82"
}

func localShotPath(path string) bool {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) {
		return false
	}
	root, err := windows.UTF16PtrFromString(filepath.VolumeName(path) + `\`)
	return err == nil && windows.GetDriveType(root) == windows.DRIVE_FIXED
}

// Use the Windows Shell IFileOperation interface for one local file.
// https://learn.microsoft.com/windows/win32/api/shobjidl_core/nn-shobjidl_core-ifileoperation
func recycleFile(path string) bool {
	if !localShotPath(path) {
		return false
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := ole.CoInitializeEx(0, ole.COINIT_APARTMENTTHREADED); err != nil {
		if e, ok := err.(*ole.OleError); !ok || e.Code() != 1 {
			return false
		}
	}
	defer ole.CoUninitialize()
	cls := ole.NewGUID("{3AD05575-8857-4850-9277-11B85BDB8E09}")
	iid := ole.NewGUID("{947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8}")
	op, err := ole.CreateInstance(cls, iid)
	if err != nil {
		return false
	}
	defer op.Release()
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	shellItem := ole.NewGUID("{43826D1E-E718-42EE-BC55-A1E261C37BFE}")
	var item *ole.IUnknown
	create := windows.NewLazySystemDLL("shell32.dll").NewProc("SHCreateItemFromParsingName")
	hr, _, _ := create.Call(uintptr(unsafe.Pointer(ptr)), 0, uintptr(unsafe.Pointer(shellItem)), uintptr(unsafe.Pointer(&item)))
	if int32(hr) < 0 || item == nil {
		return false
	}
	defer item.Release()
	// COM method offsets in shobjidl_core.h, including IUnknown.
	const setFlags, deleteItem, perform = 5, 18, 21
	const recycle = 0x80000
	const silent, noConfirmation, noErrorUI, warnOnPermanent = 4, 0x10, 0x400, 0x4000
	v := (*[23]uintptr)(unsafe.Pointer(op.RawVTable))
	self := uintptr(unsafe.Pointer(op))
	hr, _, _ = syscall.SyscallN(v[setFlags], self, recycle|silent|noConfirmation|noErrorUI|warnOnPermanent)
	if int32(hr) < 0 {
		return false
	}
	hr, _, _ = syscall.SyscallN(v[deleteItem], self, uintptr(unsafe.Pointer(item)), 0)
	if int32(hr) < 0 {
		return false
	}
	hr, _, _ = syscall.SyscallN(v[perform], self)
	_, err = os.Lstat(path)
	return int32(hr) >= 0 && os.IsNotExist(err)
}

export function createStaffCheckinClient(request) {
  return {
    async staffCheckinStatus(id) {
      return (
        await request(`/api/vendor-platform/services/${encodeURIComponent(id)}/staff-checkin`)
      ).data;
    },
    async checkInStaff(id, photo, key) {
      const body = new FormData();
      body.append('photo', photo, 'camera.jpg');
      return (
        await request(`/api/vendor-platform/services/${encodeURIComponent(id)}/staff-checkin`, {
          body,
          headers: { 'Idempotency-Key': key },
        })
      ).data;
    },
    async staffCheckins(id, query = {}) {
      return (
        await request(
          `/api/vendor-platform/services/${encodeURIComponent(id)}/staff-checkins?${new URLSearchParams(query)}`
        )
      ).data;
    },
    async staffCheckinPhoto(id) {
      return (
        await request(`/api/vendor-platform/staff-checkins/${encodeURIComponent(id)}/photo`, {
          binary: true,
        })
      ).blob;
    },
  };
}

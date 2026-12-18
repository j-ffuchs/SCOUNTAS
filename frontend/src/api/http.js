import axios from 'axios';

axios.defaults.withCredentials = true;
axios.defaults.baseURL = process.env.REACT_APP_API_URL || 'http://localhost:5001';

export function apiError(error, fallback) {
  return error?.response?.data?.message || fallback;
}

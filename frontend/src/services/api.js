import axios from 'axios';
import toast from 'react-hot-toast';
import {
  clearCustomApiUrl,
  getEffectiveApiUrl,
  persistCustomApiUrl,
  probeBackendHealth,
} from './apiConfig.js';

const api = axios.create({
  baseURL: getEffectiveApiUrl().url,
});

api.interceptors.request.use(
  (config) => {
    const effectiveUrl = getEffectiveApiUrl().url;
    api.defaults.baseURL = effectiveUrl;
    config.baseURL = effectiveUrl;

    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('role');
      // Redirect to role selection home if session is unauthorized
      if (window.location.pathname !== '/') {
        toast.error('Session expired. Please log in again.');
        window.location.href = '/';
      }
    }
    return Promise.reject(error);
  }
);

export const getActiveApiConfig = () => {
  const effective = getEffectiveApiUrl();
  api.defaults.baseURL = effective.url;
  return effective;
};

export const applyCustomApiUrl = (rawUrl) => {
  const result = persistCustomApiUrl(rawUrl);
  if (result.valid) {
    api.defaults.baseURL = result.url;
  }
  return result;
};

export const resetApiUrl = () => {
  const defaultUrl = clearCustomApiUrl();
  api.defaults.baseURL = defaultUrl;
  return defaultUrl;
};

export const checkBackendHealth = async (candidateUrl) => {
  const targetUrl = candidateUrl ?? getEffectiveApiUrl().url;
  return probeBackendHealth(targetUrl, {
    httpGet: (url, options) => axios.get(url, options),
  });
};

export default api;
